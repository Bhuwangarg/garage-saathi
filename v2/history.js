/* Garage Saathi v2 -- the trail: Back, reload and scroll, kept on the tab's own browser history (round 5, audit D7).
 * Spec: docs/v2/plan/round5-back-and-sheets-ui.md section 1. Plain script, ES5, no module system.
 *
 * NO ADDRESSES PER SCREEN (v2-ux.md 2.1 stands): the address stays `/`. Each history entry carries its place as
 * `history.state`: { gs2: 1, mark, user, n, id, params, sheet?, y? }. `n` is 0 for the first place of a sign-in and
 * one more per step; `mark` is the sign-in it belongs to.
 *
 * WHY IT IS THE BROWSER'S HISTORY AND NOT A LIST OF ITS OWN. The phone's Back key, the browser's Back and a reload are
 * the browser's: a list kept in a variable dies with the page and cannot hear the key. Measured in Chrome (27 Nov,
 * evidence/round5/history-probe): entries pushed before a reload stay with the reloaded page -- Back from them fires
 * `popstate` in it, no load -- and `history.state` survives the reload. So one `popstate` handler is all of it, and the
 * entry a page loads on is where a reload, or an update moving the page (round 2b), comes back to.
 *
 * WHOSE ENTRIES. A sign-in makes a mark (kept on the device beside the session, `v2SignMark`) and every entry carries
 * it. An entry whose mark is not the device's mark now -- the last person's, the same person's from before they signed
 * out, the page's very first -- is NOT OURS: Back walks past it and so leaves the app, and a reload onto it starts at
 * the door. A session that ran out and came back through the PIN (boot.js expire) keeps its mark: that is a pause.
 *
 * WHAT IS A STEP. A move of the router to another screen, or to the same screen with other params, made by the person:
 * pushed. Not a step, so the entry is rewritten: the first place of a sign-in or a page start, a move made while a
 * sheet's entry is on top (More -> a screen), and a move a screen marks in place (inPlace()). A sheet opening is a step
 * of its own (Back closes it first); a sheet closed by anything but Back takes its entry off again. */
(function (root) {
  'use strict';

  var MARK_KEY = 'v2SignMark';

  var here = null;          // the state of the entry the tab is on, as this module last wrote or read it
  var ignore = 0;           // popstates this module caused itself (a sheet's entry taken off)
  var landing = false;      // the next route change is the first place of a sign-in or page: rewritten, not pushed
  var inPlaceNext = false;  // the next route change rewrites the entry (a tab inside a screen, a back control's fallback)
  var pendingY = null;      // where to scroll once the screen is drawn; null: leave it
  var queued = null;        // a move made while a sheet's entry was still being taken off: written once that is done
  var started = false;
  var listening = false;

  function hist() { return root.history || null; }
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function router() { return root.Router || null; }
  function overlay() { return root.V2 || null; }

  function markNow() {
    try { var s = store(); var m = s ? JSON.parse(s.getItem(MARK_KEY) || 'null') : null; return m && m.mark && m.user ? m : null; } catch (e) { return null; }
  }
  function makeMark(userId) {
    var m = { user: String(userId), mark: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) };
    try { var s = store(); if (s) s.setItem(MARK_KEY, JSON.stringify(m)); } catch (e) { /* no storage: entries of this page only */ }
    return m;
  }
  function dropMark() { try { var s = store(); if (s) s.removeItem(MARK_KEY); } catch (e) { /* nothing kept */ } }

  // Is this entry this sign-in's?
  function ours(st) {
    var m = markNow();
    return !!(st && st.gs2 === 1 && m && st.mark === m.mark && st.user === m.user && st.id);
  }

  function copy(o) {
    if (!o || typeof o !== 'object') return o;
    var out = {}, k;
    for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = (o[k] && typeof o[k] === 'object') ? copy(o[k]) : o[k];
    return out;
  }
  function same(a, b) {
    try { return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b); } catch (e) { return false; }
  }
  function placeFor(route, n) {
    var m = markNow();
    return { gs2: 1, mark: m ? m.mark : null, user: m ? m.user : null, n: n, id: route.id, params: route.params == null ? null : copy(route.params) };
  }
  function write(kind, st) {
    var h = hist();
    if (!h) { here = st; return; }
    try { if (kind === 'push') h.pushState(st, ''); else h.replaceState(st, ''); } catch (e) { /* a page that cannot keep history: Back stays the browser's */ }
    here = st;
  }
  function scrollY() {
    var d = root.document;
    return root.pageYOffset || (d && d.documentElement && d.documentElement.scrollTop) || 0;
  }

  /* ---------- the router's moves ---------- */

  function onRoute(snap) {
    if (!started || !snap || !snap.id) return;
    /* A sheet's entry is on its way off (history.back() is answered a moment later, by a popstate): a move made now --
     * a save that closes its sheet and opens the card -- would be written on the entry that is about to be left. It
     * waits for that popstate, then is written as usual. */
    if (ignore > 0) { queued = { id: snap.id, params: snap.params }; return; }
    // Nothing moved (the same screen and record again): no entry. With a sheet's entry on top, the sheet stays.
    if (here && ours(here) && here.id === snap.id && same(here.params, snap.params)) { inPlaceNext = false; return; }
    if (landing || !here || !ours(here)) {
      landing = false; inPlaceNext = false;
      write('replace', placeFor(snap, 0));
      want(0);
      return;
    }
    if (here.sheet || inPlaceNext) {
      var n = here.n;
      var wasSheet = !!here.sheet;
      inPlaceNext = false;
      write('replace', placeFor(snap, n));
      if (wasSheet) want(0); else pendingY = null;
      return;
    }
    // A step: the place being left keeps how far down it was, for when Back returns to it.
    var left = copy(here);
    left.y = scrollY();
    try { var h = hist(); if (h) h.replaceState(left, ''); } catch (e) { /* the scroll is not kept */ }
    write('push', placeFor(snap, here.n + 1));
    want(0);
  }

  /* ---------- sheets (v2/ui/overlay.js tells us) ---------- */

  function onSheet(kind, how) {
    if (!started) return;
    if (kind === 'open') {
      if (!here || !ours(here) || here.sheet) return;
      var st = copy(here);
      st.sheet = true;
      delete st.y;
      write('push', st);
      return;
    }
    if (kind === 'close') {
      if (how === 'back') return;                              // Back already took its entry
      if (here && here.sheet) {
        ignore++;
        try { hist().back(); } catch (e) { ignore--; }
      }
    }
  }

  /* ---------- Back and Forward ---------- */

  function onPop(e) {
    var st = e ? e.state : null;
    if (ignore > 0) {
      ignore--; here = st;
      if (!ignore && queued) { var q = queued; queued = null; onRoute(q); }
      return;
    }
    var V = overlay();
    // A question is open: Back answers it No, and the entry Back took is put back under it.
    if (V && typeof V.questionOpen === 'function' && V.questionOpen()) {
      var took = here;
      here = st;
      try { V.answerNo(); } catch (err) { /* answered */ }
      if (took) write('push', took);
      return;
    }
    // A sheet is open: Back closes it -- asking first when something is entered in it (overlay.js).
    if (V && typeof V.sheetOpen === 'function' && V.sheetOpen()) {
      var popped = here;
      here = st;
      Promise.resolve(V.askCloseSheet('back')).then(function (closed) {
        if (!closed && popped) write('push', popped);           // kept: its entry goes back on top
      });
      return;
    }
    if (ours(st)) {
      // `here` first: the router's move then finds itself already there and adds nothing (onRoute, "nothing moved").
      here = st;
      want(typeof st.y === 'number' ? st.y : 0);
      var R = router();
      var ok = !!(R && typeof R.go === 'function' && R.go(st.id, st.params));
      if (!ok) { try { hist().back(); } catch (err) { /* nowhere further */ } }   // a screen this person no longer holds
      return;
    }
    // Not ours: walk past it. From the first place of a sign-in this is what leaves the app.
    try { hist().back(); } catch (err) { /* nothing behind */ }
  }

  /* ---------- what boot, the frame and the screens call ---------- */

  /* The page starts: where it is, when that is this sign-in's. Returns { userId, id, params } or null. */
  function start() {
    var h = hist();
    if (h) { try { h.scrollRestoration = 'manual'; } catch (e) { /* older browsers scroll by themselves */ } }
    if (!listening && root.addEventListener) { root.addEventListener('popstate', onPop); listening = true; }
    var R = router();
    if (R && typeof R.onChange === 'function') R.onChange(onRoute);
    var V = overlay();
    if (V && typeof V.onSheet === 'function') V.onSheet(onSheet);
    started = true;
    var st = h ? h.state : null;
    if (ours(st)) {
      here = copy(st);
      if (here.sheet) {                                         // a sheet does not survive a reload: its screen does
        delete here.sheet;
        write('replace', here);
      }
      return { userId: String(st.user), id: st.id, params: st.params == null ? null : copy(st.params) };
    }
    here = null;
    landing = true;
    return null;
  }

  /* A person signed in. `fresh` is a sign-in from the door (a new trail); otherwise the mark is kept when it is theirs. */
  function signedIn(user, fresh) {
    if (!user || !user.id) return;
    var m = markNow();
    if (fresh || !m || m.user !== String(user.id)) { makeMark(user.id); landing = true; }
    else if (!here || !ours(here)) landing = true;
  }

  /* A sign-out the person chose: the mark goes, and the entry under the sign-in screen belongs to nobody. */
  function signedOut() {
    dropMark();
    write('replace', { gs2: 1, mark: null, user: null, n: 0, id: null, params: null });
    landing = true;
    want(0);
  }

  /* The next route change rewrites the entry instead of adding one (a tab inside a screen). */
  function inPlace() { inPlaceNext = true; }
  /* The next route change is the first place of this sign-in or page (boot's landing when a resume could not open). */
  function land() { landing = true; }

  /* A detail's own back control (the job card's arrow, the bus page's back): the browser's Back when there is a place
   * of this sign-in behind; otherwise `fallback()` (the parent), rewriting the entry, so it never leaves the app. */
  function up(fallback) {
    if (here && ours(here) && !here.sheet && here.n > 0) {
      try { hist().back(); return true; } catch (e) { /* fall through */ }
    }
    inPlaceNext = true;
    var ok = typeof fallback === 'function' ? fallback() : false;
    if (ok === false) inPlaceNext = false;
    return ok;
  }

  /* The frame drew a screen: scroll where the move said -- the top after a step, where it was left after Back. */
  function drawn() {
    if (pendingY === null) return;
    var y = pendingY;
    pendingY = null;
    try { root.scrollTo(0, y); } catch (e) { /* no window to scroll */ }
  }
  function want(y) { pendingY = y; }

  var api = {
    start: start, signedIn: signedIn, signedOut: signedOut, inPlace: inPlace, land: land, up: up, drawn: drawn, onSheet: onSheet,
    // Read only, for checks and for boot's move: the entry the tab is on.
    here: function () { return here ? copy(here) : null; },
    ours: ours,
    // Test seam only: a node suite runs several pages through one module.
    _reset: function () { here = null; ignore = 0; landing = false; inPlaceNext = false; pendingY = null; queued = null; started = false; },
    _onPop: onPop, _onRoute: onRoute
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GsHistory = api;
})(typeof window !== 'undefined' ? window : this);
