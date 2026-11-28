/* Garage Saathi v2 -- the trail: Back, reload and scroll, kept on the tab's own browser history (round 5, audit D7).
 * Spec: docs/v2/plan/round5-back-and-sheets-ui.md section 1. Plain script, ES5, no module system.
 *
 * NO ADDRESSES PER SCREEN (v2-ux.md 2.1 stands): the address stays `/`. Each history entry carries its place as
 * `history.state`: { gs2: 1, mark, user, n, pos, key, id, params, sheet?, y? }. `n` is 0 for the first place of a
 * sign-in and one more per step; `pos` is the entry's position in this sign-in's trail, one more per entry added (a
 * sheet's entry too); `mark` is the sign-in it belongs to; `key` is the place's own, made once when the place is (see
 * arrival() below).
 *
 * WHY IT IS THE BROWSER'S HISTORY AND NOT A LIST OF ITS OWN. The phone's Back key, the browser's Back and a reload are
 * the browser's: a list kept in a variable dies with the page and cannot hear the key. Measured in Chrome (27 Nov,
 * evidence/round5/history-probe): entries pushed before a reload stay with the reloaded page -- Back from them fires
 * `popstate` in it, no load -- and `history.state` survives the reload. So one `popstate` handler is all of it, and the
 * entry a page loads on is where a reload, or an update moving the page (round 2b), comes back to.
 *
 * NOTHING IS ADDED TO THE TAB'S HISTORY IN ANSWER TO A BACK (round 5 returned, the audit's item 1). The Back button,
 * a phone's Back key and chrome.tabs.goBack() SKIP every entry of a page that added an entry with no touch since the
 * browser last moved it (the audit's probe, evidence/round5-check/drivers/realback-probe.js T7: one such entry, and
 * the next Back leaves the app with whatever was typed). So:
 *   - a Back that must not close what is open (a question; a sheet that holds something entered) is undone by moving
 *     FORWARD to the entry it took (history.go), which adds nothing;
 *   - an entry is added only when the person touched the page (a press, a key that is not Esc) since the page started
 *     or since the browser last moved the tab; without that a move takes the entry's place, and a sheet opened then
 *     has no entry of its own (Back with it open moves forward again and closes it);
 *   - each popstate is read from where the tab now is, never by counting: Chrome drops a page's own move when the
 *     person's next Back comes in the same instant, and runs it late at other times (evidence/round5/returned/probes/
 *     twoback-probe.txt, F0 and F3fast). A move of this module's own is known by the position it goes to.
 * Every pushState below, with the touch before it, is listed in the spec, section 1.
 *
 * WHOSE ENTRIES. A sign-in makes a mark (kept on the device beside the session, `v2SignMark`) and every entry carries
 * it. An entry whose mark is not the device's mark now -- the last person's, the same person's from before they signed
 * out, the page's very first -- is NOT OURS: Back walks past it and so leaves the app, and a reload onto it starts at
 * the door. A session that ran out and came back through the PIN (boot.js expire) keeps its mark: that is a pause.
 *
 * WHAT IS A STEP. A move of the router to another screen, or to the same screen with other params, made by the person:
 * pushed. Not a step, so the entry is rewritten: the first place of a sign-in or a page start, a move made while a
 * sheet's entry is on top (a save that opens the card), a move a screen marks in place (inPlace()), and a move with no
 * touch since the browser last moved the tab. A sheet opening is a step of its own (Back closes it first); a sheet
 * closed by anything but Back takes its entry off again. */
(function (root) {
  'use strict';

  var MARK_KEY = 'v2SignMark';
  var STALE_MS = 3000;      // a move of ours whose popstate has not come in this long is not waited for any more

  var here = null;          // the state of the entry the tab is on, as this module last wrote or read it
  var expect = null;        // a move of this module's own on its way: { pos, at }; the popstate arriving at `pos` is it
  var landing = false;      // the next route change is the first place of a sign-in or page: rewritten, not pushed
  var inPlaceNext = false;  // the next route change rewrites the entry (a tab inside a screen, a back control's fallback)
  var pendingY = null;      // where to scroll once the screen is drawn; null: leave it
  var queued = null;        // a move made while a move of ours was on its way: written once it has arrived
  var touched = false;      // a touch since the page started or since the browser last moved the tab (Back, Forward)
  var sheetAt = null;       // the entry the tab belongs on while a sheet is open: its own, or (no entry) its screen's
  var bare = false;         // the open sheet has no entry of its own (it opened with no touch since a Back)
  var started = false;
  var listening = false;
  var seq = 0;              // for newKey(): places made by this page, in order

  function hist() { return root.history || null; }
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function router() { return root.Router || null; }
  function overlay() { return root.V2 || null; }
  function asked(V, name) { return !!(V && typeof V[name] === 'function' && V[name]()); }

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
  // Where an entry stands in the trail; null for one written before positions were kept (a tab moved by an update).
  function posOf(st) { return st && typeof st.pos === 'number' && isFinite(st.pos) ? st.pos : null; }
  function next(st) { var p = posOf(st); return p === null ? null : p + 1; }
  /* A place's own key: made once, when the place is made, and kept in its entry's state. A POSITION IS NOT ONE (round 6
   * returned twice): after Back, the next step is made at the position the left one had, so a key of mark and position
   * named the new place as the old one, and a list opened from a count again kept what the person had left there. */
  function newKey() { seq += 1; return Date.now().toString(36) + '-' + seq.toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
  function placeFor(route, n, pos, key) {
    var m = markNow();
    return { gs2: 1, mark: m ? m.mark : null, user: m ? m.user : null, n: n, pos: pos, key: key || newKey(), id: route.id,
             params: route.params == null ? null : copy(route.params) };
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

  /* A move of this module's own, from the entry `from` to the entry at position `to` (the one before, a sheet's entry
   * Back took): history.go, which adds nothing. Without positions (an entry written before they were kept) it is one
   * step, forward or back as `dir` says. */
  function own(to, from, dir) {
    var h = hist();
    if (!h) return false;
    var p = posOf(from), d = (to !== null && p !== null) ? to - p : dir;
    if (!d) return false;
    expect = { pos: to, at: Date.now() };
    try { if (d === -1) h.back(); else if (d === 1) h.forward(); else h.go(d); } catch (e) { expect = null; return false; }
    return true;
  }
  function mine(st) {
    if (!expect) return false;
    if (expect.pos === null) return true;                       // a one-step move with no position: the next popstate
    return posOf(st) === expect.pos && ours(st);
  }
  function stale() { return !!(expect && Date.now() - expect.at > STALE_MS); }

  /* ---------- the router's moves ---------- */

  function onRoute(snap) {
    if (!started || !snap || !snap.id) return;
    if (stale()) { expect = null; queued = null; }
    /* A move of ours is on its way (a sheet's entry being taken off, the tab going forward to a sheet's entry): a
     * move made now -- a save that closes its sheet and opens the card -- would be written on the entry that is about
     * to be left. It waits for that popstate, then is written as usual. */
    if (expect) { queued = { id: snap.id, params: snap.params }; return; }
    // Nothing moved (the same screen and record again): no entry. With a sheet's entry on top, the sheet stays.
    if (here && ours(here) && here.id === snap.id && same(here.params, snap.params)) { inPlaceNext = false; return; }
    if (landing || !here || !ours(here)) {
      landing = false; inPlaceNext = false;
      write('replace', placeFor(snap, 0, 0));
      want(0);
      return;
    }
    /* Not a step: a sheet's entry is on top (the move takes its place), a move in place, or no touch since the
     * browser last moved the tab -- a push then would make the Back button skip every entry of the app. */
    if (here.sheet || inPlaceNext || !touched) {
      var n = here.n;
      var top = !!here.sheet || !inPlaceNext;
      /* A move a screen marks in place (a tab inside it) is the same place, so the same key: the count it was opened
       * from is not applied again over the person's tab. Any other move written over the entry is a new place. */
      var keep = inPlaceNext && !here.sheet ? here.key : null;
      inPlaceNext = false;
      write('replace', placeFor(snap, n, posOf(here), keep));
      if (top) want(0); else pendingY = null;
      return;
    }
    // A step: the place being left keeps how far down it was, for when Back returns to it.
    var left = copy(here);
    left.y = scrollY();
    try { var h = hist(); if (h) h.replaceState(left, ''); } catch (e) { /* the scroll is not kept */ }
    write('push', placeFor(snap, here.n + 1, next(here)));
    want(0);
  }

  /* ---------- sheets (v2/ui/overlay.js tells us) ---------- */

  function onSheet(kind) {
    if (!started) return;
    if (kind === 'open') { sheetOpened(); return; }
    if (kind === 'close') { sheetAt = null; bare = false; offSheet(); }
  }
  function sheetOpened() {
    if (!here || !ours(here)) return;
    // A sheet opened from a sheet, or onto a sheet's entry still on top: it adds nothing.
    if (here.sheet) { sheetAt = copy(here); bare = false; return; }
    // No touch since the browser last moved the tab: no entry of its own (onPop moves forward again when Back takes
    // the screen's own entry with this sheet open).
    if (!touched) { sheetAt = copy(here); bare = true; return; }
    var st = copy(here);
    st.sheet = true;
    st.pos = next(here);
    delete st.y;
    write('push', st);
    sheetAt = copy(st);
    bare = false;
  }
  // A sheet's entry with no sheet open goes: the tab goes back to its screen's own entry. Once; a move of ours on its
  // way is waited for (settle() looks again when it arrives).
  function offSheet() {
    if (!here || !here.sheet || expect) return;
    var p = posOf(here);
    own(p === null ? null : p - 1, here, -1);
  }

  /* ---------- Back and Forward ---------- */

  /* A move of ours arrived: what it was waiting for. */
  function settle() {
    var V = overlay();
    var open = asked(V, 'sheetOpen');
    if (here && here.sheet && !open) { offSheet(); return; }     // the sheet closed while the tab went to its entry
    // A sheet opened while the last one's entry was going off: it gets its own now (or none, with no touch).
    if (open && here && !here.sheet && !bare) sheetOpened();
    if (queued && !expect) { var q = queued; queued = null; onRoute(q); }
  }

  function onPop(e) {
    var st = e ? e.state : null;
    if (mine(st)) { expect = null; here = st; settle(); return; }
    /* The browser moved the tab: the person's Back or Forward (or a move of ours, late, landing somewhere else: read
     * the same way). A move of ours not yet arrived is not waited for; neither is what was queued behind it. */
    expect = null; queued = null;
    touched = false;
    var V = overlay();
    var before = here;
    here = st;
    // A question is open: Back answers it No, and the tab goes forward again to the entry it was on. Nothing added.
    if (asked(V, 'questionOpen')) {
      try { V.answerNo(); } catch (err) { /* answered */ }
      toward(sheetAt || before, st);
      return;
    }
    // A sheet is open (and not on its way out).
    if (asked(V, 'sheetOpen')) {
      if (asked(V, 'sheetHolds')) {
        // Something entered: the sheet stays with every letter; the tab goes forward to the sheet's entry and the
        // person is asked. "Close it" closes it, and its close takes the entry off (onSheet).
        toward(sheetAt || before, st);
        V.askCloseSheet('back');
        return;
      }
      // Nothing entered: Back closes it. With the sheet's own entry on top, Back took that entry. Otherwise (a sheet
      // with no entry of its own, or one whose entry a move took over) Back took its screen's, which the tab goes
      // forward to again: the screen and the tab's entry stay in step.
      var took = before;
      V.askCloseSheet('back');
      if (took && ours(took) && !took.sheet) toward(took, st);
      return;
    }
    // A sheet's entry, and no sheet (Forward onto a sheet already closed): back to its screen's own entry.
    if (ours(st) && st.sheet) { offSheet(); return; }
    if (ours(st)) {
      // `here` first: the router's move then finds itself already there and adds nothing (onRoute, "nothing moved").
      want(typeof st.y === 'number' ? st.y : 0);
      var R = router();
      var ok = !!(R && typeof R.go === 'function' && R.go(st.id, st.params));
      if (!ok) { try { hist().back(); } catch (err) { /* nowhere further */ } }   // a screen this person no longer holds
      return;
    }
    // Not ours: walk past it. From the first place of a sign-in this is what leaves the app.
    try { hist().back(); } catch (err) { /* nothing behind */ }
  }
  // Undo a Back (or two): the tab goes forward to `to`, the entry it belongs on. Nothing is added to the history.
  function toward(to, from) {
    if (!to || !from) { own(null, from, 1); return; }
    var p = posOf(to);
    if (p !== null && posOf(from) !== null && p <= posOf(from)) return;   // already there, or past it
    own(p, from, 1);
  }

  /* ---------- what boot, the frame and the screens call ---------- */

  // A press, or a key that is not Esc: what Chrome counts as the person touching the page (user activation). A finger
  // counts when it lifts (a finger that scrolls never lifts as a press: its pointer is cancelled).
  function touch(ev) {
    var t = ev && ev.type;
    if (t === 'keydown' && (ev.key === 'Escape' || ev.key === 'Esc')) return;
    if (t === 'pointerdown' && ev.pointerType && ev.pointerType !== 'mouse') return;
    if (t === 'pointerup' && (!ev.pointerType || ev.pointerType === 'mouse')) return;
    touched = true;
  }

  /* The page starts: where it is, when that is this sign-in's. Returns { userId, id, params } or null. */
  function start() {
    var h = hist();
    if (h) { try { h.scrollRestoration = 'manual'; } catch (e) { /* older browsers scroll by themselves */ } }
    if (!listening && root.addEventListener) {
      root.addEventListener('popstate', onPop);
      ['keydown', 'mousedown', 'pointerdown', 'pointerup'].forEach(function (t) { root.addEventListener(t, touch, true); });
      listening = true;
    }
    var R = router();
    if (R && typeof R.onChange === 'function') R.onChange(onRoute);
    var V = overlay();
    if (V && typeof V.onSheet === 'function') V.onSheet(onSheet);
    started = true;
    var st = h ? h.state : null;
    if (ours(st)) {
      here = copy(st);
      /* A sheet does not survive a reload: its screen does, on the screen's OWN entry. Rewriting the sheet's entry as
       * the screen's (round 5's first version) left the screen twice in the trail, and the first Back did nothing
       * (the audit's item 3). The tab goes back one instead; the popstate that answers is this module's own. */
      if (here.sheet) offSheet();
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

  /* A sign-out the person chose: the mark goes, and the entry under the sign-in screen belongs to nobody.
   * WHAT dropMark() PROTECTS (the audit's break 02), and why taking it out shows nowhere: IN THE APP AS IT IS, IT IS A
   * SECOND LOCK. The mark is the device's (localStorage), so dropping it reaches every tab: a tab that follows the
   * device after a sign-out made in another tab reloads onto an entry whose mark is gone, and start() hands nothing of
   * before back to boot (test_v2_history_back.js B10, which goes red without this line). The first lock is boot's: a
   * start with no session drops whatever start() handed back (boot.js enter(), `resumeAt = null`), and a sign-in from
   * the door then makes a new mark -- so the same person signing in again there starts on their first screen with
   * nothing of before the sign-out behind it either way (test_v2_back_browser.js "a tab follows the device ... the SAME
   * person": measured red only with both locks taken out, evidence/round5/returned/breaks m11). In the tab that signed
   * out, the next sign-in comes from the door and makes a new mark anyway. */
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
    /* WHICH ARRIVAL A SCREEN IS DRAWING (round 6 returned, point 1): the place the tab stands on -- its own key, made
     * when the place was: a new one for each step (also a step made again at a position Back left: round 6 returned
     * twice), the same one through every redraw and every move the screen marks in place, and the same one again on
     * Back to it. A list opened from a count applies the count's tab, filter and empty search once per arrival by this
     * key: `Router.current()` hands back a new copy of the params on every redraw, so a screen that compared the params
     * object applied them again on every redraw and the person's search and tab were undone by anybody else's change.
     * An entry written before places had keys (a tab an update moved) is named by its sign-in and position, as before.
     * null before there is an entry. */
    arrival: function () {
      if (!here) return null;
      if (here.key) return String(here.key);
      return here.pos != null ? String(here.mark) + ':' + String(here.pos) : null;
    },
    ours: ours,
    // Test seam only: a node suite runs several pages through one module.
    _reset: function () { here = null; expect = null; landing = false; inPlaceNext = false; pendingY = null; queued = null; touched = false; sheetAt = null; bare = false; started = false; },
    _onPop: onPop, _onRoute: onRoute, _touch: function () { touched = true; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GsHistory = api;
})(typeof window !== 'undefined' ? window : this);
