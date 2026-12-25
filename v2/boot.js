/* Garage Saathi v2 — boot. The last script, and the only one that calls anything.
 *
 * Every other module in v2 declares and returns: `db.js`, `sync.js`,
 * `pullapply.js`, `night.js`, `caps.js`, `router.js`, `cache.js`, the `ui/*`
 * builders and every screen. None of them runs anything at load. This file is
 * where the app starts, which is why it is last in `index.html` and why there is
 * exactly one of it.
 *
 * It owns four things:
 *
 *  1. `S` — the app state. Created here because `router.js` reads the role from
 *     `S.user` at call time, `cache.js` writes `S.cache`, and the screens read
 *     both. One object, created by the script that loads last, so nothing can
 *     capture it before it exists.
 *
 *  2. Density. The machine chooses it, not the role (`screens-shell.md §1.2`),
 *     and it is re-evaluated on the only `resize` listener in the app.
 *
 *  3. The sync wiring. Five callbacks, and the absence of a sixth — see
 *     `wireSync()`.
 *
 *  4. `replica()` — `{behind, complete}` from one place, so the frame and all
 *     thirteen screens cannot disagree about whether this device has everything.
 *     `screens-shell.md §1.8` turns that into a rule with teeth: no aggregate
 *     figure may be drawn without `stale: true` while `complete` is false, and a
 *     screen that computed its own answer would be the way that rule rots.
 *
 * What it deliberately does NOT do: draw. The frame, the nav and the screen are
 * `Shell.mount(screenId)`'s, which is the integrator's named seam. Boot decides
 * WHICH screen and when; it writes no markup.
 */
(function (root) {
  'use strict';

  /* The app state. Four fields and no more:
   *   user  — the signed-in person, or null. The role lives here, and `caps.js`
   *           and `router.js` read it at call time.
   *   route — the current screen id, mirrored from Router.onChange so a screen
   *           can read it without reaching into the router.
   *   stack — the one-deep back stack, mirrored the same way (`router.js`).
   *   cache — the in-memory store copies, written only by `Cache.load`.
   * A fifth field here would be state with no owner, which is how v1's globals
   * got to where they are. */
  const S = { user: null, route: null, stack: [], cache: {} };

  /* Both clauses of the density rule, evaluated separately.
   *
   * `screens-shell.md §1.2` writes them as one media query. They are two here so
   * that each can be observed on its own, because dropping either one is a
   * DIFFERENT bug and a check has to be able to tell them apart: width alone
   * puts a desk rail on a tablet in landscape, which is also 1024x768 and is
   * held in two hands; `pointer: fine` alone puts 32 px rows on a 1366x768
   * touchscreen laptop. Both failures were named in the foundation (§3.7.2)
   * before either was written, and neither is visible in a number. */
  const DESK_WIDTH = '(min-width: 1024px)';
  const DESK_POINTER = '(pointer: fine)';

  // One evaluation per 250 ms, per §1.2. A resize is a stream of events, and
  // re-reading two media queries per event would be the cheapest possible way to
  // make a window drag feel like the app is thinking.
  const DENSITY_MS = 250;

  /* Housekeeping runs after the first paint, never before it. Pruning a year of
   * GPS events is one transaction per store and the yard is waiting on a screen;
   * the rows have been there for a year and can wait eight more seconds. */
  const PRUNE_DELAY_MS = 8000;

  /* Redraws are coalesced. `onStatus` fires several times per sync tick and the
   * poller ticks every four seconds, so an un-coalesced redraw would re-mount
   * the whole screen on a timer for a device that is merely online. */
  const REDRAW_MS = 120;

  // The one screen outside the capability table, because nobody is signed in
  // when it is drawn and a signed-out device holds nothing (`router.js`).
  const LOGIN = 'login';

  /* Every dependency is resolved at CALL time, never captured at load.
   *
   * `DB` and `Sync` are top-level consts in classic scripts, the rest are
   * globals their own file assigns. Resolving per call is this codebase's idiom
   * (`v2/night.js`, `v2/router.js`) and it is what makes the load order a
   * dependency order rather than a load-time coupling: a module that captured
   * its neighbours at load would turn every ordering mistake into a blank page,
   * which is exactly what `test_v2_boot.js` is checking cannot happen. */
  function pick(name) {
    if (typeof root !== 'undefined' && root && root[name]) return root[name];
    return undefined;
  }
  function db() { return (typeof DB !== 'undefined' && DB) || pick('DB') || null; }
  function sync() { return (typeof Sync !== 'undefined' && Sync) || pick('Sync') || null; }
  function caps() { return (typeof Caps !== 'undefined' && Caps) || pick('Caps') || null; }
  function router() { return (typeof Router !== 'undefined' && Router) || pick('Router') || null; }
  // The trail, round 5 (v2/history.js); null on a page that has not loaded it.
  function gsHistory() { return (root && root.GsHistory) || null; }
  function landOn(hs) { if (hs && typeof hs.land === 'function') hs.land(); return true; }
  function cache() { return (typeof Cache !== 'undefined' && Cache) || pick('Cache') || null; }
  function pullApply() { return (typeof PullApply !== 'undefined' && PullApply) || pick('PullApply') || null; }
  function shell() { return (typeof Shell !== 'undefined' && Shell) || pick('Shell') || null; }

  /* ===== Density ========================================================= */

  function mq(q) {
    const m = root && root.matchMedia;
    // No matchMedia at all → yard. Yard is the default AND the safe failure:
    // a 64 px row on a desk is merely roomy, a 32 px row in a yard is unusable.
    if (typeof m !== 'function') return false;
    try { return !!m.call(root, q).matches; } catch (e) { return false; }
  }

  // 'desk' or 'yard'. Role is not in this rule: a supervisor at the gate on a
  // phone gets yard and the same supervisor at the office desk gets desk.
  function density() {
    return (mq(DESK_WIDTH) && mq(DESK_POINTER)) ? 'desk' : 'yard';
  }

  /* `data-density` goes on `<html>`, beside `data-v2` — `tokens.css` requires
   * them on the SAME element, because its dark guard is
   * `[data-v2]:not([data-theme="light"])` and that selector only sees
   * `data-theme` where `data-v2` is. `index.html` ships `data-density="yard"`
   * already, so the first paint is never undensified and this only ever
   * corrects it. */
  let applied = null;
  function applyDensity() {
    const d = density();
    const el = root && root.document && root.document.documentElement;
    if (el && el.setAttribute) el.setAttribute('data-density', d);
    // The nav is a bar at yard and a rail at desk, so a density CHANGE is a
    // different frame and not a restyle of the same one. The first evaluation is
    // not a change: start() draws the frame itself, immediately after this, and
    // a redraw queued here would be a second mount of the same screen.
    const changed = applied !== null && d !== applied;
    applied = d;
    if (changed) redraw();
    return d;
  }

  let densityTimer = null;
  let watching = false;
  /* The only `resize` listener in the app (§1.2). Guarded so a second call
   * cannot add a second one: two listeners is two evaluations per event, which
   * is the debounce defeated by the thing it was added for. */
  function watchDensity() {
    if (watching || !root || typeof root.addEventListener !== 'function') return;
    watching = true;
    root.addEventListener('resize', function () {
      if (densityTimer) clearTimeout(densityTimer);
      densityTimer = setTimeout(function () { densityTimer = null; applyDensity(); }, DENSITY_MS);
    });
  }

  /* ===== The replica, in one place ======================================= */

  /* `{behind, complete}`, the only answer in the app to "does this device have
   * everything yet?".
   *
   * `skipCount` is `Sync.info().notStored` — records the pull could not store.
   * They count against completeness because the cursor is held behind them and
   * the replica really is short (`v2/pullapply.js:219`). Reading it from
   * anywhere else is how a screen ends up drawing an incomplete total as final,
   * which is [E] 2170703. */
  function replica() {
    const pa = pullApply();
    const s = sync();
    const i = (s && s.info) ? s.info() : {};
    if (!pa || !pa.replicaState) return { behind: 0, complete: false, filling: true };
    const r = pa.replicaState(i.lastRev, i.tableMax, i.notStored);
    /* `filling`: the server's copy is still ARRIVING -- no pull has come back yet,
     * or the cursor is behind the server's last revision. Narrower than
     * `!complete` on purpose: a record that would not store, or a store sealed
     * for the previous person, also make the replica incomplete, and neither of
     * those ends by waiting, so a screen that drew "loading" for them would draw
     * it for ever. Audit A5: while the copy is arriving a total is not a total,
     * and Today draws loading instead of a zero. */
    r.filling = !pa.replicaState(i.lastRev, i.tableMax, 0).complete;
    /* AND a store this device could not read, which is the other half of being
     * short and the one the server's cursor cannot see. `Cache.unread()` holds
     * the names: a read that failed, or a store still belonging to the previous
     * person and therefore sealed (`v2/cache.js`). Either way the in-memory
     * picture has a hole in it, so `complete` is false — which is §1.8's rule
     * reaching all thirteen screens at once: no aggregate figure is drawn
     * without `stale: true`. It is also what makes `unread()` load-bearing
     * rather than a field nobody reads. */
    const c = cache();
    let held = [];
    try { held = (c && c.unread) ? c.unread() : []; } catch (e) { held = []; }
    if (!held.length) return r;
    return { behind: r.behind, complete: false, filling: r.filling };
  }

  /* ===== Drawing, which is Shell's ======================================= */

  /* A field on the screen has the cursor. Text, a number, a date, a box being
   * ticked: something a person is in the middle of, which a redraw would throw
   * away with whatever they had typed or ticked. */
  function editing() {
    const d = root && root.document;
    const a = d && d.activeElement;
    if (!a || !a.tagName || typeof a.closest !== 'function') return false;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName))) return false;
    return !!a.closest('#screen');
  }

  /* Wait for the field to let go of the cursor, then draw. One listener at a
   * time: a second background change while somebody is still typing joins the
   * redraw that is already waiting. */
  let waitingForBlur = false;
  function redrawOnBlur() {
    const d = root && root.document;
    if (waitingForBlur || !d || typeof d.addEventListener !== 'function') return;
    waitingForBlur = true;
    d.addEventListener('focusout', function gone() {
      // focusout fires BEFORE focus lands on the next element, so look after it
      // has: tabbing from one field of this screen to the next is still typing.
      setTimeout(function () {
        if (editing()) return;
        d.removeEventListener('focusout', gone, true);
        waitingForBlur = false;
        redraw();
      }, 0);
    }, true);
  }

  /* A press is on from pointerdown until its click comes. A background redraw between the two took the button from under
   * the finger, and then no click comes at all: while the photo before was still going up, one press of Take photo in
   * twenty did nothing (25 Dec 2026). The rule and its times are the new app's (next/kit.js, afterPress): a click follows
   * its lift by 400 ms at most, and nothing waits longer than 2 s for one that never comes. */
  const CLICK_MS = 400, PRESS_MS = 2000;
  let press = null;                      // { id: the pointer's, until: when it counts as over }
  function pressing() { return !!press && Date.now() < press.until; }
  function watchPress() {
    if (!root || typeof root.addEventListener !== 'function') return;
    root.addEventListener('pointerdown', function (ev) {
      // another button of the mouse and a second finger do not click
      if (!ev.button && ev.isPrimary !== false) press = { id: ev.pointerId, until: Date.now() + PRESS_MS };
    }, true);
    root.addEventListener('pointerup', function (ev) {
      if (press && ev.pointerId === press.id) press.until = Math.min(press.until, Date.now() + CLICK_MS);
    }, true);
    root.addEventListener('pointercancel', function (ev) { if (press && ev.pointerId === press.id) press = null; }, true);
    root.addEventListener('click', function () { press = null; }, true);
  }

  let redrawTimer = null;
  let routeChanged = false;
  /* Draw the screen again, coalesced to one mount per REDRAW_MS.
   *
   * `opts.route` says the person moved: a route change, a sign-in, a sign-out.
   * Anything else is a BACKGROUND redraw -- data arrived, a refusal came back --
   * and a background redraw never lands under a field that has the cursor
   * (audit A4): it waits for the field to let go. Nor under a press (pressing),
   * whose end it waits for. The screen being redrawn is the one that is already
   * showing, so nothing is late that was not already on screen. */
  function redraw(opts) {
    if (opts && opts.route) routeChanged = true;
    if (redrawTimer) return;
    redrawTimer = setTimeout(function () {
      redrawTimer = null;
      const moved = routeChanged;
      routeChanged = false;
      if (!moved && pressing()) { redraw(); return; }
      if (!moved && S.user && editing()) { redrawOnBlur(); return; }
      const sh = shell();
      if (!sh || typeof sh.mount !== 'function') return;
      /* The router's own route, but only while there is a session to have one.
       *
       * `go()` is the only thing that moves `Router.current()` and it cannot
       * move to the login, which is not in the capability table — so the route
       * a person was last on OUTLIVES their sign-out. Without this clause
       * `signOut()` would re-mount that screen, `Caps.holds(null, id)` would
       * refuse it, and the person would be left reading "this is not open to
       * you" where the login should be. A signed-out device holds no screen
       * (`v2/router.js`'s own header), so it is `S.route` that answers here. */
      const cur = S.user ? (router() && router().current ? router().current() : null) : null;
      /* A screen that throws must not stop the next redraw: the timer has
       * already been cleared, so swallowing this leaves the app drawing. The
       * console line is the half that matters — a swallowed exception with
       * nothing written down is how a screen stops redrawing and nobody finds
       * out (`v2/router.js:111` learnt the same thing about its listeners). */
      /* The PARAMS go with the id. Without them every sync tick re-mounted the
       * current screen with `params: null`, so a Job card lost the card it is
       * about and Duty's lookup tab lost its entry — four seconds after you
       * opened it, on a screen nobody had touched. `jobcard.js:827` and
       * `duty.js:525` read `m.params`; the route still has them, so dropping
       * them here was the frame being handed less than the router held. */
      try { sh.mount(cur && cur.id ? cur.id : S.route, cur ? cur.params : null); } catch (e) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[v2] Shell.mount failed for ' + (cur && cur.id), e);
        }
      }
    }, REDRAW_MS);
  }

  /* ===== Sync ============================================================= */

  /* Five callbacks, and the absence of a sixth. (The fifth, onNoSession, came
   * with review gap 1 on 23 Nov 2026: see reconnect() below.)
   *
   * `v2/sync.js` also accepts a callback that counted discarded local edits.
   * It is not wired here and is not named here, because `INTEGRATION-NOTES` 4
   * says it can no longer fire at all: B3 keeps the key in the outbox and the
   * server merges it, so there is no discarded edit left to count. A callback
   * that cannot fire is worse than none — the next person reads the wiring and
   * believes conflicts are handled.
   *
   * An absence has to be checked or it comes back, so `test_v2_boot.js` greps
   * this file for that callback's name. Which is also why this comment describes
   * it instead of spelling it: a check that trips on prose about itself teaches
   * people to delete checks (`scripts/check-v2-isolation.sh` learnt that the
   * hard way on its own invariant 3).
   *
   * What replaces it is `onRefused(n, reasons)`: a refusal the device could not
   * resolve, which is a named reason and a Retry rather than a dialog
   * (`v2-contract.md §4.0`). It reaches the person through `Sync.info()` —
   * Me's device card and the nav's "Me (3)" count — so the handler's whole job
   * is to redraw. */
  function wireSync() {
    const s = sync();
    if (!s || typeof s.start !== 'function') return false;
    s.start({
      onStatus: function () { statusChanged(); },
      onApplied: function () { refresh().catch(function () {}); },
      /* Said at the moment it happens, not left as "Me (1)" (audit D17): the frame says the server did not take
       * it, and why, and Me lists it with what can be done about it. */
      onRefused: function (n, reasons) {
        const sh = shell();
        if (sh && typeof sh.refusedNow === 'function') { try { sh.refusedNow(n, reasons); } catch (e) { /* the redraw still shows it */ } }
        redraw();
      },
      onStoreFail: function () { redraw(); },
      /* Round 3, returned (audit point 1): the photos waiting to be sent. 'full': the phone would not keep their list;
       * they are still sent while the page is open, and the person is told once, in words, by the frame. 'refused': the
       * server will never take one; the screen is drawn again so that its tile says so.
       * 'sent' (round 3, returned twice, small thing 1): the card in this device's database holds the photo's link now,
       * and a screen draws from S.cache, which still holds the bytes, so a redraw alone would say "Sending" again. It is
       * read first (refresh), and drawn through redraw(): never under a field with the cursor, nor an open camera. */
      onPhotos: function (what) {
        const sh = shell();
        if (what === 'full' && sh && typeof sh.photosFull === 'function') { try { sh.photosFull(); } catch (e) { /* the photos still go */ } }
        if (what === 'sent') { refresh().catch(function () {}); return; }
        /* 'refused' (round 3, returned a third time, small thing 1): read first too. A photo made small for its second
         * try is no longer the one the screen holds in memory, so a redraw alone left its tile saying "Sending". Drawn
         * whatever the read finds: the refusal itself is kept by Sync, not by the record. */
        if (what === 'refused') { refresh().catch(function () {}).then(function () { redraw(); }); return; }
        redraw();
      },
      onNoSession: function () { reconnect(); },
    });
    return true;
  }

  /* SIGNED IN WITH NO SESSION -- on the PIN this device keeps, while the server
   * could not be reached (login.js's offline fallback). Review gap 1
   * (STAGE-1-CHECK.md, 23 Nov 2026): nothing that person saved was ever sent, and
   * nothing said so. Sync asks on every tick; this asks the server once at a time,
   * quietly, with that same kept PIN, so the moment it answers they have a session
   * and what they saved goes out. The frame says "Only on this phone" meanwhile.
   *   refused  the server holds this account and refuses the kept PIN (changed,
   *            retired, turned off): the PIN pad, with the reason, as for any
   *            refused session
   *   unknown  the server does not hold this account: asking again cannot help,
   *            so it stops; "Only on this phone" stays, which is the truth
   *   anything else (offline, locked, nothing kept): the next tick asks again */
  let reconnecting = false;
  let reconnectStopped = false;
  function reconnect() {
    if (reconnecting || reconnectStopped || !S.user) return;
    const L = login();
    if (!L || typeof L.quietSignIn !== 'function') return;
    reconnecting = true;
    Promise.resolve(L.quietSignIn(S.user)).then(function (r) {
      reconnecting = false;
      if (r === 'refused') expireWhenFree();
      else if (r === 'unknown') reconnectStopped = true;
    }, function () { reconnecting = false; });
  }

  /* The sync status changed -- which, on a device that is merely online, is
   * twice every four seconds (syncing, synced).
   *
   * It used to answer every one with `redraw()`, which re-mounted the screen:
   * audit A4, measured at 4,000 ms intervals on Store, People, Buses, Jobs and
   * Today, the cursor gone from a search box after one letter and a duty-board
   * tick wiped a second and a half after it was made. Now the frame's status
   * area answers (`Shell.status()`: the "No signal" button and Me's count), and
   * the body is drawn again only when it shows a sync fact that has changed --
   * the network went or came back, or the first copy finished arriving.
   *
   * One status is not about display at all: the server refused this person's
   * session (A2). That sends them to the PIN pad. */
  function statusChanged() {
    const s = sync();
    let i = {};
    try { i = (s && s.info) ? s.info() : {}; } catch (e) { i = {}; }
    if (S.user && i.left) { leaveDevice(); return; }      // this tab's person is no longer the device's (point 4)
    if (S.user && i.refused) { expireWhenFree(); return; }
    const sh = shell();
    if (sh && typeof sh.status === 'function') {
      if (sh.status()) redraw();
      return;
    }
    redraw();                         // an older frame with no status area: as before
  }

  /* Re-read whatever the screens are already holding, then redraw.
   *
   * `Cache.load` with no names re-reads only the stores that already have a copy
   * and that `v2/db.js` marked dirty, so a pull that applied nothing this device
   * cares about costs nothing here -- and now that is true of the redraw too:
   * `Cache.load` keeps a store's old array when the re-read carries the same
   * rows, so if no array changed, nothing on any screen can have changed, and
   * the screen is left exactly as it is (audit A4). */
  async function refresh() {
    const c = cache();
    const before = Object.assign({}, S.cache);
    if (c) await c.load();
    const now = S.cache || {};
    const names = Object.keys(now);
    let moved = names.length !== Object.keys(before).length;
    for (let k = 0; !moved && k < names.length; k++) moved = now[names[k]] !== before[names[k]];
    if (moved) redraw();
  }

  /* ===== The session ====================================================== */

  // The signed-in person, or null. The token carries the user id (`Sync.tokenUser`)
  // and when it runs out, so the role is one get by id — never a store scan,
  // because the nav is the one thing on screen that must not wait for data.
  async function restoreSession() {
    const s = sync(), d = db();
    const id = (s && s.tokenUser) ? s.tokenUser() : '';
    // Nobody is signed in, so nobody signs local edits: a signer left in storage by
    // a sign-in on the kept PIN must not make this a "signed in, no session" device.
    // In this tab only: the device's signer may be a person signed in on the kept PIN in another tab (point 4).
    if (!id || !d || !d.get) { S.user = null; actorHere(s); return null; }
    let u = null;
    try { u = (await d.get('users', id)) || null; } catch (e) { u = null; }
    /* A SESSION FOR NOBODY THIS DEVICE CAN SHOW. The old app kept its sign-in
     * under the same name as this one, so on a PC that ran it this app opened on
     * that sign-in, found no such person in its own copy, drew the sign-in screen
     * -- and synced under the old app's session behind it, with nobody signed in
     * on the screen (re-check of 23 Nov 2026, STAGE-1-CHECK.md). This app's
     * session now has a name of its own (v2/sync.js, takeOwnState), and a session
     * is still for the person on the screen: one with nobody to show is ended,
     * and the PIN starts a new one. */
    if (!u) {
      if (s && typeof s.logout === 'function') s.logout();
      if (s && typeof s.setActor === 'function') s.setActor('');
      S.user = null;
      return null;
    }
    /* AND WHETHER IT IS STILL GOOD. Audit A2: this read the user id out of the
     * token and never the expiry beside it, so a device opened the next morning
     * went straight into yesterday's screens on a session that had died in the
     * night, got a 401 on its first poll, and from then on said "No signal" for
     * as long as anybody looked at it. An expired session is now what it is: the
     * PIN pad, for the same person, with the reason on it. The data on the device
     * is left exactly where it is.
     *
     * Measured against the SERVER's clock (`Sync.now()` carries the offset from
     * the last pull): the expiry is the server's, and a phone whose clock runs a
     * day fast must not be sent to the PIN pad on every reload. */
    const exp = (s && s.tokenExpiry) ? s.tokenExpiry() : 0;
    const now = (s && s.now) ? s.now() : Date.now();
    if (exp && exp <= now) {
      if (s && typeof s.logout === 'function') s.logout();
      actorHere(s);                     // the other tabs of this person find it out themselves, when nobody is typing
      S.user = null;
      if (u) askPin(u);
      return null;
    }
    S.user = u;
    return S.user;
  }

  /* Nobody signs this tab's edits -- in this tab only (v2/sync.js setActorHere). */
  function actorHere(s) {
    if (s && typeof s.setActorHere === 'function') s.setActorHere('');
    else if (s && typeof s.setActor === 'function') s.setActor('');
  }

  /* ===== A tab follows the device (the audit's return order of 26 Nov 2026, point 4) =====
   *
   * One person is signed in on a device at a time. When it is no longer this tab's person -- they signed out, or
   * somebody else signed in, in another tab -- this tab leaves them at once: it does not wait for a quiet moment (the
   * person signed out; a half-typed sheet here goes, and what they saved and had not sent stays on their own list,
   * round 2, for their next sign-in). It holds none of their records in memory and fetches and sends nothing as them
   * again (v2/sync.js, "A tab follows the device"). It signs NOBODY out: no logout, no signer written, no kept PIN
   * dropped, no Cache.signedOut -- the other tab did what was chosen there, and by now the session in storage may be
   * the next person's. A reload, which reads the device as it is, is the whole of it. Found out three ways: the storage
   * event for the names that say who is signed in, the tab coming back into view, and the start of every sync tick. */
  let leaving = false;
  function followDevice() {
    if (leaving || !S.user) return;
    const s = sync();
    let gone = false;
    try { gone = !!(s && typeof s.leftDevice === 'function' && s.leftDevice()); } catch (e) { gone = false; }
    if (gone) leaveDevice();
  }
  function leaveDevice() {
    if (leaving) return;
    leaving = true;
    const s = sync();
    try { if (s && typeof s.leave === 'function') s.leave(); } catch (e) { /* the reload ends it anyway */ }
    S.user = null;
    S.cache = {};
    S.route = LOGIN;
    resumeAt = null;
    const c = serviceWorkers();
    if (isAppWorker(c && c.controller) || (root.navigator && root.navigator.onLine)) {
      try { root.location.reload(); return; } catch (e) { /* drawn here instead */ }
    }
    /* With the old app's worker in charge and no signal a reload opens nothing: the sign-in screen, drawn here, as a
     * sign-out draws it -- and nothing of the device written. */
    leaving = false;
    const sh = shell();
    if (sh && typeof sh.forgetSaid === 'function') sh.forgetSaid();
    redraw({ route: true });
  }
  function watchDevice() {
    if (!root || typeof root.addEventListener !== 'function') return;
    const s = sync();
    const names = (s && s.personNames) || ['v2Token', 'v2SyncActor'];
    root.addEventListener('storage', function (e) {
      if (!e || e.key === null || names.indexOf(e.key) >= 0) followDevice();   // null: storage cleared in another tab
    });
    const d = root.document;
    if (d && typeof d.addEventListener === 'function') {
      d.addEventListener('visibilitychange', function () { if (!d.hidden) followDevice(); });
    }
  }

  function login() { return (typeof Login !== 'undefined' && Login) || pick('Login') || null; }

  /* The PIN pad for this person, with the reason they are looking at it. */
  function askPin(user) {
    const L = login();
    if (L && typeof L.resume === 'function') L.resume(user, 'lgSignedOut');
  }

  /* ===== A session the server refused ===================================== */

  /* Where the person was when their session was refused, so the PIN takes them
   * back there rather than to the front door. Kept for that person only. */
  let resumeAt = null;

  /* Audit A2, the half that happens while the app is open: the server answered
   * a poll with 401 (the twelve hours ran out, or the PIN was changed on another
   * device). The app used to drop the token and then say "No signal" for ever,
   * with nothing to press but Me -> Sign out.
   *
   * Now the person is sent to the PIN pad, for their own name, with one line
   * saying why, and the screen they were on comes back after the PIN. Their
   * unsent work stays queued under their name and goes out once they are back.
   *
   * Not while they are typing or have a sheet open: whatever they are entering
   * can still be saved on the device, and taking the screen from under them
   * would lose it. They are sent the moment they let go. */
  let expiring = null;
  function expireWhenFree() {
    if (expiring) return;
    const go = function () {
      expiring = null;
      if (!S.user) return;
      // A session came back while this waited (the person signed in again): nothing to send them to.
      const sy = sync();
      try { if (sy && sy.info && sy.info().authed) return; } catch (e) { /* ask the pad */ }
      const d = root && root.document;
      const sheetOpen = !!(d && d.querySelector && d.querySelector('dialog[open]'));
      if (editing() || sheetOpen) { expiring = setTimeout(go, 1000); return; }
      expire();
    };
    go();
  }

  function expire() {
    if (!S.user) return false;
    const r = router();
    const cur = (r && r.current) ? r.current() : null;
    resumeAt = { userId: S.user.id, id: cur && cur.id ? cur.id : null, params: cur ? cur.params : null };
    const who = S.user;
    const s = sync();
    // The actor signs local edits; nobody is signed in to make any until the PIN -- here. The other tabs of this person
    // find the session ended themselves, each when nobody is typing in it; written to the device, it would make them
    // leave at once (point 4).
    actorHere(s);
    S.user = null;
    S.cache = {};
    S.route = LOGIN;
    const sh = shell();
    if (sh && typeof sh.forgetSaid === 'function') sh.forgetSaid();
    askPin(who);
    redraw({ route: true });
    return true;
  }

  /* The screen this device opens on.
   *
   * `screensFor` is capability-ordered, so the first held screen is the role's
   * front door. Null means signed in and holding nothing, which is a real state
   * with its own frame (`screens-shell.md` §1.7's no-permission body) and must
   * not be quietly turned into the login screen. */
  function firstScreen() {
    const r = S.user && S.user.role ? String(S.user.role) : null;
    if (!r) return LOGIN;
    const c = caps();
    const held = (c && c.screensFor) ? c.screensFor(r) : [];
    return held.length ? held[0] : null;
  }

  /* ===== Moving to a new build (round 2b) ================================= */

  /* A device runs every file of ONE build of this app, and every open page moves
   * to a new build together (v2/sw.js, "One build, whole"). The worker that takes
   * over after a deploy asks each page which build it runs; this is the page's
   * half.
   *
   * WHEN A PAGE MOVES. When a worker of this app is in charge of it whose build is
   * not this page's -- or is this page's, but this page was put together by the
   * worker from before round 2b, which refreshed each file on its own and could
   * mix two builds. A page loaded from the network, or through the old app's
   * worker, is the server's build and stays unless the builds differ.
   *
   * WHILE IT WAITS IT IS AN ORDINARY WORKING PAGE: it fetches and sends as the build
   * it is (the audit's return order, point 2: an office PC parked on the duty board
   * must not go stale because the cursor was left in a box). It stops (Sync.standDown)
   * only where an older page really must not sync: when the build in charge keeps
   * this device's records under other rules than this page's files do (another copy
   * contract, which the worker says in both its messages; an old tab refilling a
   * copy under the one-copy rules was the audit's round-2 point 3), or when this
   * page was put together by the worker from before round 2b (it may be files of
   * two builds).
   *
   * AND IT MOVES WHEN NOBODY IS IN THE MIDDLE OF SOMETHING. No sheet open, no field
   * with the cursor, no input on the screen in front that the person has not left
   * (point 1, below: ticks on the duty board, a photo taken on the gate round), and
   * nothing touched for 15 s (the old app's own rule for its reloads), or the page
   * out of sight. On the sign-in screen at once: nothing is there to lose but a PIN
   * being typed. There is no time limit: waiting costs nothing, and forcing it
   * would lose what is being entered. A note says what it waits for -- the person
   * finishing what they are entering, or leaving this screen -- and nothing when it
   * waits for neither. The move is a reload; the person comes back to the same
   * screen, signed in.
   *
   * NO LOOP. A page moves at most once per load, only ever onto a build the worker
   * holds whole, and not again within two minutes of its last move. The old app's
   * worker taking the scope back is not a build of this app and moves nothing. */
  const MOVE_QUIET_MS = 15000;
  const MOVE_AGAIN_MS = 120000;
  const UPDATE_CHECK_MS = 30 * 60000;
  const UPDATE_CHECK_MIN_MS = 5 * 60000;
  const ASK_WORKER_MS = 3000;
  const MOVED_KEY = 'v2Moved';
  const move = {
    page: '',            // this page's build, as the server wrote it into the document
    servedBy: null,      // null until known: 'build' | 'other' | 'oldworker' | 'oldapp' | 'network'
    inCharge: null,      // the build of the worker of this app now in charge of this page, when known
    contract: undefined, // ...and the copy contract it said (undefined: it did not say)
    held: null,          // the route (id + params) whose screen holds input the person has not left; null: none
    notice: null,        // the note up while this page waits: 'entering' | 'leave' | null
    said: {},            // the notes said on this load (round 2c): each at most once
    due: false,          // this page has to move
    gone: false,         // ...and is reloading
    booting: false,      // start() has not finished: the once-per-device moves (settleOwn, settleCopies) may be running
    timer: null,
    touched: 0,
    lastCheck: 0,
  };
  function serviceWorkers() { const n = root && root.navigator; return (n && n.serviceWorker) || null; }
  function isAppWorker(w) { return !!(w && w.scriptURL && /\/v2\/sw\.js(\?|$)/.test(String(w.scriptURL))); }
  function pageBuild() {
    const d = root && root.document;
    const el = d && d.documentElement;
    return String((el && el.getAttribute && el.getAttribute('data-build')) || '');
  }

  /* Which build a worker of this app serves, or null if it does not say (a worker
   * from before round 2b, or one that is gone). */
  function askWorker(w) {
    return new Promise(function (resolve) {
      let done = false;
      const end = function (v) { if (!done) { done = true; resolve(v); } };
      let ch = null;
      try { ch = new root.MessageChannel(); } catch (e) { end(null); return; }
      const t = setTimeout(function () { end(null); }, ASK_WORKER_MS);
      ch.port1.onmessage = function (ev) {
        clearTimeout(t);
        const m = (ev && ev.data) || {};
        end(m.type === 'gs-build' ? { build: String(m.build || ''), whole: m.whole !== false, contract: m.contract } : null);
      };
      try { w.postMessage({ type: 'gs-build?' }, [ch.port2]); } catch (e) { clearTimeout(t); end(null); }
    });
  }

  function learnt(answer) {
    if (!answer || !answer.build || answer.whole === false) return;   // not a build this page could move onto
    move.inCharge = answer.build;
    move.contract = answer.contract;
    decideMove();
  }

  function decideMove() {
    if (move.due || !move.inCharge) return;
    if (move.inCharge !== move.page) { moveDue(); return; }
    if (move.servedBy === 'oldworker') moveDue();
  }

  /* The copy contract of this page's own files (v2/db.js). */
  function pageContract() {
    const d = db();
    return d ? d.copyContract : undefined;
  }

  /* Must this page stop syncing while it waits? Only when the build in charge keeps
   * records under other rules (a contract it did not say counts as other), or when
   * this page was put together by the worker from before round 2b. */
  function mustStandDown() {
    if (move.servedBy === 'oldworker') return true;
    const mine = pageContract();
    if (mine === undefined || mine === null || move.contract === undefined || move.contract === null) return true;
    return Number(move.contract) !== Number(mine);
  }

  function standDownIfNeeded() {
    if (!move.due || !mustStandDown()) return;
    const s = sync();
    if (s && typeof s.standDown === 'function') { try { s.standDown(); } catch (e) { /* the move still happens */ } }
  }

  function moveDue() {
    move.due = true;
    standDownIfNeeded();
    tryMove();
  }

  /* A sheet is open (a toast is a <dialog> too, and is not one). */
  function sheetOpen() {
    const d = root && root.document;
    return !!(d && d.querySelector && d.querySelector('dialog[open]:not(.ov-toast)'));
  }

  /* A field has the cursor (inside a sheet or on the screen). */
  function fieldFocused() {
    const d = root && root.document;
    const a = d && d.activeElement;
    if (a && a.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName))) return true;
    return !!(a && a.isContentEditable);
  }

  /* Somebody is in the middle of something: a sheet open, or a field with the
   * cursor. */
  function midEntry() {
    return sheetOpen() || fieldFocused();
  }

  /* A SCREEN THAT HOLDS INPUT (the audit's return order, point 1). Ticks on the duty
   * board, a photo taken on the gate round: input on the screen itself, outside any
   * sheet, that a reload would throw away -- measured by the audit, 3 ticks became 0
   * and a driver's photo went, with no sheet open and no field holding the cursor.
   * No screen has to say so: an `input` or `change` from a form control outside a
   * <dialog> (a search box is not input), or a click on a file field outside one
   * (the camera is about to open, and its answer can race a timer), marks the screen
   * in front -- the router's id and params. The mark holds until the person leaves
   * that screen: not on a timer, not when the cursor leaves the field, not when the
   * page goes out of sight (they may be reading the register, or WhatsApp). A view
   * that changes inside the screen (the gate list and a bus's check) keeps it. */
  function routeKey() {
    const r = router();
    let cur = null;
    try { cur = (r && r.current) ? r.current() : null; } catch (e) { cur = null; }
    try { return JSON.stringify([cur && cur.id ? cur.id : null, cur && cur.params ? cur.params : null]); } catch (e) { return String(cur && cur.id); }
  }
  function insideSheet(t) {
    return !!(t && typeof t.closest === 'function' && t.closest('dialog'));
  }
  function onScreenInput(e) {
    const t = e && e.target;
    if (!t || !t.tagName || !/^(INPUT|TEXTAREA|SELECT)$/.test(String(t.tagName))) return;
    if (String(t.type || '').toLowerCase() === 'search') return;
    if (insideSheet(t)) return;
    move.held = routeKey();
  }
  /* A PAGE'S SEARCH GOES TO THE TOP ON A PHONE (round 7 returned, the audit's fault 4 -- Store's search -- and then every
   * page's): the first letter typed into a search box of the page, not of a sheet, brings the box to the top of the
   * screen, so that what it finds starts in the top half and stays above a phone's keyboard. The layout sweep, typing
   * into each, found the first result below the middle of a 740 px phone on Jobs (425 px), People (454) and Fuel's
   * pieces (406) and fills (370), as Store's was (649) before this. Only on the first letter, so the
   * screen does not move while the person types on; after the screen's own handlers (a microtask), so a list drawn
   * again under the box does not undo it. The header is not fixed (shell.css), so the box goes to the very top. */
  function searchToTop(e) {
    const t = e && e.target;
    if (!t || String(t.tagName || '') !== 'INPUT' || String(t.type || '').toLowerCase() !== 'search') return;
    if (insideSheet(t) || density() === 'desk') return;
    // What the box held before this letter: kept on the box, or what it was drawn with when a screen drew it again.
    const before = t.__gsSearchWas !== undefined ? t.__gsSearchWas : String(t.defaultValue || '');
    const now = String(t.value == null ? '' : t.value);
    t.__gsSearchWas = now;
    if (before && !now) { releaseSearch(); return; }        // the box emptied: the page is its own height again
    if (before || !now || typeof Promise !== 'function') return;
    Promise.resolve().then(function () {
      const box = (typeof t.closest === 'function' && t.closest('label')) || t;
      if (box.isConnected === false) return;
      holdForSearch(box);
      if (typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'start' });
    });
  }
  /* ...AND STAYS THERE HOWEVER FEW ROWS IT LEAVES (round 7's branch, the audit's look at 5b65063, SEEN-ON-THE-RETURN.md
   * B). With few rows left the page was shorter than the screen, the browser scrolled it back, and the box was where it
   * began: at 360 x 740 the first result was at 443 px on Jobs ("NL01 B 4822", 2 rows), 454 on People ("Shankar Lal
   * Shar", 1), 368 on the Duty board and 335 on Buses; Store's, whose list is a box of a fixed height, at 157. So the
   * screen is held at least as tall as the box's place in it and one screen more, before the box is brought up, and
   * for as long as the search holds letters: when the box is emptied, or the person goes to another screen, it is its
   * own height again. A min-height on the screen's own element (#screen, the body's one scrolling child's content),
   * which a new screen's frame replaces. */
  const searchHeld = { key: null };
  function holdForSearch(box) {
    const d = root.document;
    const sc = d && typeof d.getElementById === 'function' ? d.getElementById('screen') : null;
    if (!sc || !sc.style || typeof sc.getBoundingClientRect !== 'function' || typeof box.getBoundingClientRect !== 'function') return;
    const tall = Math.ceil(box.getBoundingClientRect().top - sc.getBoundingClientRect().top + (Number(root.innerHeight) || 0));
    if (!(tall > 0)) return;
    sc.style.minHeight = tall + 'px';
    searchHeld.key = routeKey();
  }
  function releaseSearch() {
    if (searchHeld.key === null) return;
    searchHeld.key = null;
    const d = root.document;
    const sc = d && typeof d.getElementById === 'function' ? d.getElementById('screen') : null;
    if (sc && sc.style) sc.style.minHeight = '';
  }
  function onScreenFileClick(e) {
    const t = e && e.target;
    if (!t || String(t.tagName || '') !== 'INPUT' || String(t.type || '').toLowerCase() !== 'file') return;
    if (insideSheet(t)) return;
    move.held = routeKey();
  }
  function screenHeld() {
    if (move.held === null) return false;
    if (move.held !== routeKey()) { move.held = null; return false; }   // they left that screen
    return true;
  }

  function movedAt() {
    try { const m = JSON.parse(root.sessionStorage.getItem(MOVED_KEY) || 'null'); return m && Number(m.at) || 0; } catch (e) { return 0; }
  }

  function mayMoveNow() {
    // Never in the middle of this page's own start: round 2's once-per-device move to a copy per person runs there.
    if (move.booting) return false;
    const c = serviceWorkers();
    const ctl = c && c.controller;
    // Onto a build this device holds whole; or, with the old app's worker in charge, from the network.
    if (!isAppWorker(ctl) && !(root.navigator && root.navigator.onLine)) return false;
    if (Date.now() - movedAt() < MOVE_AGAIN_MS) return false;
    if (!S.user) return true;
    if (midEntry()) return false;
    if (screenHeld()) return false;
    const d = root.document;
    if (d && d.hidden) return true;
    return Date.now() - move.touched >= MOVE_QUIET_MS;
  }

  /* What the note says while this page waits, and only when it is true: the screen
   * holds input until they leave it, or they are entering something (a field has the
   * cursor) on a screen that holds none. On a screen that holds input it is always
   * "when you leave this screen", whether or not a field has the cursor: that is when
   * the page opens the new version there, not when they finish entering (round 2c:
   * the duty board, three ticks, the cursor on a tick box, measured by the audit).
   * Nothing while a sheet is open (a toast opens inside the sheet, at its foot, where
   * its Save is), and nothing when the page waits only for its own start, its two
   * minutes, or a touch a moment ago.
   *
   * Each of the two notes is said at most once on a load of the page, for a toast's
   * own time: a note that came up again at every click away and back sat over the
   * duty board's Save six times in 100 s (the audit's m1 on aa7c3ad). A reason that
   * ends takes its note down; the shell never shows two at once. */
  function waitReason() {
    if (move.booting || sheetOpen()) return null;
    if (screenHeld()) return 'leave';
    if (fieldFocused()) return 'entering';
    return null;
  }
  function sayWaiting(reason) {
    if (reason === move.notice) return;
    move.notice = reason;
    if (reason) {
      if (move.said[reason]) return;
      move.said[reason] = true;
    }
    const sh = shell();
    try { if (sh && typeof sh.updateNotice === 'function') sh.updateNotice(reason); } catch (e) { /* the move still happens */ }
  }

  function tryMove() {
    clearTimeout(move.timer);
    move.timer = null;
    if (!move.due || move.gone) return;
    if (mayMoveNow()) { moveNow(); return; }
    sayWaiting(waitReason());
    move.timer = setTimeout(tryMove, 1000);
  }

  /* The move itself: where this person was, kept for the page that comes back
   * (start(), below), then the reload. */
  function moveNow() {
    move.gone = true;
    try {
      /* Where the person is goes with the tab's own history entry (v2/history.js), which the reload keeps: this note
       * says only when the page moved, and from which build to which (round 5). */
      root.sessionStorage.setItem(MOVED_KEY, JSON.stringify({ from: move.page, to: move.inCharge, at: Date.now() }));
    } catch (e) { /* no session storage: they come back to their first screen */ }
    root.location.reload();
  }

  /* The screen a move left, for this person only, once. */
  function takeMoved() {
    let m = null;
    try { m = JSON.parse(root.sessionStorage.getItem(MOVED_KEY) || 'null'); } catch (e) { m = null; }
    if (!m || !m.userId || !m.id || !(Date.now() - Number(m.at || 0) < MOVE_AGAIN_MS)) return null;
    try { root.sessionStorage.setItem(MOVED_KEY, JSON.stringify({ at: m.at })); } catch (e) { /* kept: harmless */ }
    return { userId: String(m.userId), id: m.id, params: m.params || null };
  }

  /* A deploy is found by the browser on a navigation, or when this page asks:
   * every half hour, and whenever the person comes back to the app or the network
   * comes back. Only while a worker of this app is in charge: the old app's is not
   * this app's to update. */
  function checkForUpdate() {
    const c = serviceWorkers();
    if (!c || typeof c.getRegistration !== 'function') return;
    if (Date.now() - move.lastCheck < UPDATE_CHECK_MIN_MS) return;
    move.lastCheck = Date.now();
    Promise.resolve(c.getRegistration()).then(function (reg) {
      if (reg && isAppWorker(reg.active) && typeof reg.update === 'function') return reg.update();
      return null;
    }).catch(function () { /* offline: the next look */ });
  }

  function onWorkerMessage(e) {
    const m = (e && e.data) || {};
    if (m.type === 'gs-build?') {
      // The worker taking over asks which build this page runs, and says its own.
      const p = e.ports && e.ports[0];
      try { if (p) p.postMessage({ type: 'gs-page', build: move.page }); } catch (err) { /* it reloads us instead */ }
      if (!e.source || isAppWorker(e.source)) learnt({ build: String(m.build || ''), whole: m.whole !== false, contract: m.contract });
    } else if (m.type === 'gs-moved') {
      // This page was reloaded by the worker from a build before round 2b, which could not be asked first.
      const sh = shell();
      try { if (sh && typeof sh.updatedWhileOpen === 'function') sh.updatedWhileOpen(); } catch (err) { /* said nothing */ }
    }
  }

  function onControllerChange() {
    const c = serviceWorkers();
    const ctl = c && c.controller;
    if (!isAppWorker(ctl)) return;          // the old app's worker: not a build of this app
    askWorker(ctl).then(learnt);
  }

  function watchBuild() {
    move.page = pageBuild();
    const c = serviceWorkers();
    if (!c || typeof c.addEventListener !== 'function') return;
    c.addEventListener('message', onWorkerMessage);
    c.addEventListener('controllerchange', onControllerChange);
    try { if (typeof c.startMessages === 'function') c.startMessages(); } catch (e) { /* delivered at load instead */ }
    ['pointerdown', 'keydown', 'input', 'focusin'].forEach(function (ev) {
      root.addEventListener(ev, function () { move.touched = Date.now(); }, true);
    });
    // Input on the screen in front, outside any sheet (point 1), and the person leaving that screen.
    const d0 = root.document;
    if (d0 && typeof d0.addEventListener === 'function') {
      d0.addEventListener('input', onScreenInput, true);
      d0.addEventListener('input', searchToTop);
      d0.addEventListener('change', onScreenInput, true);
      d0.addEventListener('click', onScreenFileClick, true);
    }
    const r = router();
    if (r && typeof r.onChange === 'function') {
      r.onChange(function () {
        if (move.held !== null && move.held !== routeKey()) move.held = null;
        if (searchHeld.key !== null && searchHeld.key !== routeKey()) releaseSearch();     // another screen: its own height
      });
    }
    // Who put this page together.
    const ctl = c.controller;
    if (!ctl) move.servedBy = 'network';
    else if (!isAppWorker(ctl)) move.servedBy = 'oldapp';
    else {
      askWorker(ctl).then(function (a) {
        move.servedBy = !a ? 'oldworker' : (a.build === move.page ? 'build' : 'other');
        if (a) learnt(a); else decideMove();
        standDownIfNeeded();     // a page the worker before round 2b put together does not sync once it has to move
      });
    }
    setInterval(checkForUpdate, UPDATE_CHECK_MS);
    const d = root.document;
    if (d && typeof d.addEventListener === 'function') {
      d.addEventListener('visibilitychange', function () { if (!d.hidden) checkForUpdate(); });
    }
    root.addEventListener('online', checkForUpdate);
  }

  /* ===== start ============================================================ */

  let started = false;

  /* The boot sequence, in the order `screens-shell.md §1.8` specifies — the
   * frame and the nav first, from the session alone, and data behind them.
   * Eight distinct causes of "everything exists, just no data" is why the order
   * is a specification and not an implementation detail. */
  async function start() {
    if (started) return;                   // one boot per document
    started = true;

    // First, before anything waits: the worker taking over after a deploy asks this page which build it runs, and a
    // page that does not answer is reloaded (round 2b). A move this page owes waits until its start has finished.
    move.booting = true;
    watchBuild();
    // And whose tab this is: it follows the device's sign-in (point 4).
    watchDevice();
    watchPress();
    /* Back to the screen this person was on (round 5, audit D7): ONE record of where they are, the entry the tab is on
     * in its own history (v2/history.js), read here alike for a reload and for a move to a new build. The move's own
     * note now keeps only when it last moved, its loop guard; a page of the build before this one wrote where it was
     * into that note too, and it is still read, once, when the tab's entry says nothing (the deploy of this build). */
    const hs = gsHistory();
    const at = (hs && typeof hs.start === 'function') ? hs.start() : null;
    const moved = takeMoved();
    if (at) resumeAt = at;
    else if (moved) resumeAt = moved;

    applyDensity();
    watchDensity();

    const r = router();
    if (r && r.onChange) {
      /* `S.route` is a mirror, not the route. `router.js` owns it and is the
       * only thing that may change it; this copy exists so a screen can read
       * where it is without reaching into the router.
       *
       * `S.stack` is NOT mirrored. The one-deep back stack is the router's and
       * it exposes no accessor for it (`onChange` hands over `{id, params}`),
       * so a copy here could only be a second stack that disagrees with the
       * first. It stays the empty array the state shape declares. */
      r.onChange(function (cur) {
        S.route = cur && cur.id ? cur.id : null;
        redraw({ route: true });
      });
    }

    /* What of the sync state this build found under the names the old app also
     * uses is this app's own work, sorted before anything reads it (v2/sync.js,
     * settleOwn): Cache.scopeTo() at the sign-in counts what this device still
     * owes the server, and the old app's work is not that -- it stays on the old
     * app's list, for the old app to send. Once per device. */
    const sy = sync();
    if (sy && typeof sy.settleOwn === 'function') {
      try { await sy.settleOwn(); } catch (e) { /* left as it was: tried again at the next start */ }
    }
    /* And once per device, from the one shared copy this app kept until round 2 to a copy per person (audit A3):
     * everybody's waiting and refused work goes to their own copy before anybody signs in or anything is sent
     * (v2/sync.js, settleCopies). A failure leaves it all where it was, for the next start. */
    if (sy && typeof sy.settleCopies === 'function') {
      const ca = cache();
      try { await sy.settleCopies(ca && ca.KEEP_THROUGH_REBUILD); } catch (e) { /* left as it was: tried again at the next start */ }
    }

    try { await enter(); } finally { move.booting = false; }

    // Housekeeping last, and on a timer: see PRUNE_DELAY_MS.
    const c = cache();
    setTimeout(function () { if (c) c.prune().catch(function () {}); }, PRUNE_DELAY_MS);
  }

  /* ===== Entering the app, which happens twice =========================== */

  /* The post-session half of the sequence above, and the reason it is a
   * function of its own rather than four lines inside `start()`.
   *
   * `start()` opens with `if (started) return` and must keep doing so: a second
   * full boot would install a second density watcher and a second
   * `Router.onChange` subscription, and the only thing that guard ever cost is
   * that there was no supported way back INTO the app once somebody signed in.
   * v1 had `enterApp(user)` for exactly this (app.js:13947). This is v2's, and
   * `start()` and the login SHARE this body rather than one of them re-running
   * the other — a second copy of the §1.8 order is a second copy to forget.
   *
   * `user` is the person the login has just authenticated, and it is passed in
   * rather than read back out of the token because two things both have to
   * work: the device-PIN path has no token at all, and a device that has never
   * synced has no `users` row for `restoreSession()` to find. Called with no
   * argument — which is what the first boot does — it reads the session from
   * the token, as it always has.
   *
   * Every step below is idempotent on a second call: `Router.go` to the same id
   * re-notifies without moving the stack, `wireSync` replaces its five
   * callbacks and resets the one poll timer, and `Cache.load` skips a store
   * that cannot have changed.
   */
  async function enter(user) {
    if (user && user.id) S.user = user;
    else await restoreSession();
    reconnectStopped = false;            // a new sign-in may well have a session to find

    /* The trail (round 5, v2/history.js): a sign-in at the PIN from the door starts a new one; the page starting on a
     * session it found, and the PIN after a session ran out (expire, resumeAt for this person), carry on the one there. */
    const hs = gsHistory();
    if (hs && S.user && typeof hs.signedIn === 'function') {
      const pausing = !!(user && resumeAt && resumeAt.userId === S.user.id);
      hs.signedIn(S.user, !!(user && user.id) && !pausing);
    }

    /* WHOSE REPLICA IS THIS? Asked here because this is the one moment it can
     * change, and answered before a single store is read.
     *
     * REV-AUTH F1: `signOut()` leaves IndexedDB alone, `Cache.load` has no role
     * parameter, and a shared yard phone therefore handed the next person the
     * last person's rows — measured, a conductor holding zero capabilities
     * reading another crew member's salary, licence and Aadhaar URL. The
     * sentence in `signOut()` below promised that *"the next `Cache.load`
     * re-reads them under whoever is signed in then"*; this is the code that
     * makes it true. `v2/cache.js`'s `scopeTo` argues why it is a rebuild and
     * not a filter.
     *
     * STARTED HERE AND AWAITED BELOW, which is the one subtle thing in this
     * function. `scopeTo` seals the device synchronously — before its own first
     * `await` — and only then spends up to forty IndexedDB transactions
     * emptying stores. So this line is what makes the next person's rows
     * unreadable, and it costs nothing; awaiting it HERE would put the rebuild
     * in front of the frame and the nav, which is §1.8's order backwards and a
     * white page on a Core 2 Duo. It is awaited before anything reads a store,
     * which is what actually matters. */
    const ch = cache();
    const scoping = (ch && ch.scopeTo && S.user && S.user.id) ? ch.scopeTo(S.user.id) : null;

    // First paint: the frame, the nav and a skeleton body. No store read has
    // happened yet beyond the one get above, and none is waited on.
    const r = router();
    // Back to the screen this person was on when the server refused their
    // session (A2) -- theirs only: somebody else signing in starts at the door.
    const back = (resumeAt && S.user && resumeAt.userId === S.user.id) ? resumeAt : null;
    resumeAt = null;
    const first = firstScreen();
    if (back && back.id && r && r.go && r.go(back.id, back.params)) {
      // Router.onChange redrew it, with the params the screen had.
    } else if (first && first !== LOGIN && r && r.go && (landOn(hs), r.go(first))) {
      // Router.onChange redrew it.
    } else {
      S.route = first;
      redraw({ route: true });
    }

    wireSync();

    /* AND NOW the rebuild is waited for, because the line after it reads
     * stores. A screen's own `mount()` may already have asked for some: those
     * reads found the device sealed, read nothing, and will be retried by the
     * load below and by the screen's next route change. */
    if (scoping) {
      let out = null;
      try { out = await scoping; } catch (e) {
        out = { action: 'unscoped', dropped: [], kept: [], why: String(e && e.message) };
      }
      if (typeof console !== 'undefined') {
        if (out && out.action === 'unscoped' && console.error) {
          /* The fail-closed state, and it has to be loud: the device is sealed
           * and every screen will be empty and marked stale until a reload. The
           * alternative — deciding there was nothing to purge — is the next
           * person reading the last person's records with every check green. */
          console.error('[v2] this device cannot be scoped to a person, so it reads nothing: '
            + (out.why || 'reason unknown'));
        } else if (out && out.action !== 'same' && out.action !== 'claimed' && console.info) {
          console.info('[v2] replica rebuilt for this person: ' + out.action
            + ', ' + out.dropped.length + ' store(s) dropped'
            + (out.kept.length ? ', ' + out.kept.length + ' held for unsent work' : ''));
        }
      }
    }

    // Then the data the first screen draws from. FIRST_STORES is
    // `v2/pullapply.js`'s list, deliberately short, and is reused rather than
    // restated: a second list of first stores is a second list to forget.
    const pa = pullApply();
    const c = cache();
    /* AND ONLY WHEN SOMEBODY IS SIGNED IN. A signed-out device used to read all
     * sixteen FIRST_STORES into `S.cache` on every boot, for a login screen
     * that reads `users` and `meta` itself (`login.js`'s `readRoster`, which
     * exists because the roster has to arrive both on the first paint and after
     * a sign-out). On a shared phone that put the last person's rows into
     * memory with nobody signed in to hold them — the same shape as REV-AUTH
     * F1, one step earlier — and it bought the login nothing. */
    if (c && pa && pa.FIRST_STORES && S.user) await c.load(pa.FIRST_STORES).catch(function () {});
    redraw();
    return S.user;
  }

  /* The mirror of it, and NO document reload.
   *
   * A reload would be the easy way and it is the wrong one: it re-runs the
   * whole boot — the bundled seed check, the migrations, the first paint — on a
   * Core 2 Duo, to reach a screen the app can draw in one redraw. v1 reloads
   * (app.js:7093) and it is one of the places the office waits for no reason.
   *
   * `S.cache` goes with the session, and that is the part worth stating: the
   * copies in it were read under the PREVIOUS person's entitlement — staff
   * below manager receive other crew's records with their private fields
   * removed, which is what `v2/sync.js`'s `pullScope` is tracking — so leaving
   * them in memory is the next person's screen drawn from rows their own role
   * may not be shown. The stores on disk are untouched: a sign-out is not a
   * device wipe, and the next `Cache.load` re-reads them under whoever is
   * signed in then.
   *
   * THAT LAST CLAUSE WAS NOT TRUE WHEN IT WAS WRITTEN — `Cache.load` had no
   * role and read every row on disk into whoever's `S.cache` was there, which
   * is REV-AUTH F1 and the worst thing in the authorization pass. It is true
   * now, and `enter()` above is where: the replica carries the id of the person
   * it was fetched for, and a different person at the next sign-in rebuilds it.
   * The marker is deliberately NOT cleared here. It describes the disk, the
   * disk survives a sign-out, and clearing it would make the next sign-in look
   * like a device that had never pulled.
   */
  function signOut() {
    const s = sync();
    const was = S.user && S.user.id ? String(S.user.id) : '';
    const role = S.user && S.user.role ? String(S.user.role) : '';
    if (s && typeof s.logout === 'function') s.logout();
    // The actor signs local edits. Left behind, the next person's work would go
    // out under the last person's name (`v2/sync.js:187` is the same bug).
    if (s && typeof s.setActor === 'function') s.setActor('');
    S.user = null;
    S.cache = {};
    S.route = LOGIN;
    resumeAt = null;                // a sign-out is a choice: the next PIN starts at the door
    // ...and nothing this person left in the tab's history can be reached with Back (round 5, v2/history.js).
    const hs = gsHistory();
    if (hs && typeof hs.signedOut === 'function') { try { hs.signedOut(); } catch (e) { /* the trail is the browser's */ } }
    const sh = shell();
    if (sh && typeof sh.forgetSaid === 'function') sh.forgetSaid();
    /* Their kept PIN comes off this device, as the old app's sign-out does: the next sign-in here needs the server.
     * Only here -- expire() (a session the server ended) keeps it. */
    const L = login();
    if (was && L && typeof L.forgetPin === 'function') { try { L.forgetPin(was); } catch (e) { /* storage: the old app's rule, tried at its next sign-out */ } }
    /* A sign-out the person chose: their copy stays, unless their role is on v2/cache.js REMOVE_ON_SIGN_OUT and
     * nothing of theirs exists only on this device. (A session that ended by itself, expire() above, never comes
     * here.) Not awaited: the sign-in screen is drawn at once, from the sign-in names. */
    const c = cache();
    if (was && c && typeof c.signedOut === 'function') {
      Promise.resolve(c.signedOut(was, role)).then(function () { redraw({ route: true }); }, function () {});
    }
    redraw({ route: true });
    return true;
  }

  const api = {
    S: S,
    DESK_WIDTH: DESK_WIDTH,
    DESK_POINTER: DESK_POINTER,
    DENSITY_MS: DENSITY_MS,
    density: density,
    replica: replica,
    start: start,
    // The two ends of the session, which `v2/login.js` is the only caller of.
    // `start()` stays self-guarded; neither of these touches that guard.
    enter: enter,
    signOut: signOut,
    /* A request of the person's own was refused for its session (the insurance claim's Send, v2/ui/claims.js): the PIN
     * pad for them, as for a poll refused -- once no sheet is open and nobody is typing (expireWhenFree). */
    signInAgain: function () { expireWhenFree(); },
    /* A BACKGROUND redraw, for a part of the page that holds data of its own and is told when it changed: the server's
     * trace of every review (v2/crewrv.js, round 6b returned). The frame's own redraw, never a route change: coalesced,
     * and never under a field that has the cursor (audit A4) nor under a press. It takes nothing, so nobody can ask it
     * for a move. */
    redraw: function () { redraw(); },
    /* A screen's own drawing of what it has just read (Cache.landed): at once, or, under a press or a field that has the
     * cursor, as a background redraw, which waits. */
    drawRead: function (draw) { if (pressing() || (S.user && editing())) redraw(); else draw(); },
    // Test seam only (round 2b), the shape of `Shell._reset`: the page's half of a move to a new build, without the
    // rest of the boot; and what a press is. Nothing in the app reads these.
    _watchBuild: watchBuild,
    _watchPress: watchPress,
    _expire: expire,
    _moveState: function () {
      return { page: move.page, servedBy: move.servedBy, inCharge: move.inCharge, contract: move.contract, due: move.due,
               gone: move.gone, held: move.held, notice: move.notice };
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.S = S; root.Boot = api; }

  /* And this is the one call in the whole of v2's load.
   *
   * It runs at the bottom of the document, where the parser has already built
   * `#app`, rather than on the `load` event: `load` waits for every stylesheet
   * and image, and the frame does not need them to be drawn.
   *
   * The `#app` test is the condition and not a guard around one: boot mounts
   * into `#app`, so without it there is nothing to boot and calling start()
   * would be calling Shell against a document that has no root. It is also what
   * keeps a node suite loading these same sources in a stub window from booting
   * an app nobody asked for. */
  const _root = root && root.document && root.document.getElementById
    ? root.document.getElementById('app') : null;
  if (_root) start();
})(typeof window !== 'undefined' ? window : this);
