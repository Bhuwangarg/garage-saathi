/* Garage Saathi v2 — the server's trace of every review, held for the page (round 6b; the audit's E4, D16).
 *
 * The office, the crew manager, the supervisor and the owner read crew performance from ONE answer the server works
 * out (GET /crew/reviews: sync_server.crew_perf_answer; shape in docs/v2/plan/round6b-office-reviews-ui.md). Today,
 * People and Reviews draw what it says and work nothing out again, so one person's count is one number on all three.
 *
 * Not kept on the device: it lives in this page's memory only, and is forgotten when somebody else signs in here.
 *
 *   CrewRv.get(force)   ask the server (at most once a minute unless `force`); a promise of the answer or null
 *   CrewRv.state()      { state: 'idle'|'loading'|'ready'|'offline'|'failed', body, at }
 *   CrewRv.ensure()     ask if nothing is held, if what is held is a minute old, or if the connection is back after
 *                       "no connection" (at most every 15 s); returns state(). Never asks again by itself after a
 *                       real failure: that is the Retry's (a server answering 500 is not asked four times a minute).
 *   CrewRv.person(id)   that crew member's figures and reviews, or null
 *   CrewRv.review(id)   one review's copy, or null
 *   CrewRv.personOf(body, id), CrewRv.reviewOf(body, id)   the same two, over an answer a screen was handed (a check
 *                       hands one in; the screens read the page's through these, so both paths are one code)
 *   CrewRv.reset()      forget everything (a sign-out)
 */
(function (root) {
  'use strict';

  var TTL = 60000;
  var AGAIN = 15000;
  var st = fresh();

  function fresh() { return { state: 'idle', body: null, at: 0, uid: null, busy: null, tried: 0 }; }
  function online() { var n = root.navigator; return !(n && n.onLine === false); }
  function sync() { return root.Sync || null; }
  function me() { var s = root.S; return s && s.user ? String(s.user.id || '') : null; }

  // Somebody else signed in on this device: what was held was theirs.
  function mine() {
    var u = me();
    if (st.uid !== null && st.uid !== u) st = fresh();
    return u;
  }

  /* The answer arrived (or did not): the screen showing is drawn again by THE FRAME'S OWN background redraw
   * (Boot.redraw, v2/boot.js), the one every sync tick goes through. It is coalesced, and it never lands under a field
   * that has the cursor: it waits for the field to let go (the audit's A4). Round 6b, returned (point 2): this called
   * Shell.mount itself, at once, so the answer arriving while somebody typed emptied People's "Find a person" box and
   * took the cursor out of Reviews' search. Never Shell.mount from here; with no frame on the page (a check that loads
   * this file alone), nothing is drawn, and the screen reads the answer on its next draw. */
  function redrawCurrent() {
    var b = root.Boot;
    if (b && typeof b.redraw === 'function') {
      try { b.redraw(); } catch (e) { /* the screen draws again on the next tick */ }
    }
  }

  function get(force) {
    var u = mine();
    if (st.busy) return st.busy;
    if (!force && st.body && Date.now() - st.at < TTL) return Promise.resolve(st.body);
    var S = sync();
    if (!S || typeof S.crewReviews !== 'function') {
      st.state = st.body ? 'ready' : 'failed';
      return Promise.resolve(st.body);
    }
    if (!st.body) st.state = 'loading';
    st.tried = Date.now();
    st.busy = Promise.resolve(S.crewReviews()).then(function (r) {
      st.busy = null;
      if (me() !== u) return null;                       // signed out or switched while it was on its way
      if (r && r.ok && r.body && typeof r.body === 'object') {
        st.body = r.body; st.at = Date.now(); st.uid = u; st.state = 'ready';
      } else if (r && r.offline) {
        st.state = st.body ? 'ready' : 'offline';
      } else {
        st.state = st.body ? 'ready' : 'failed';
      }
      redrawCurrent();
      return st.body;
    }, function () {
      st.busy = null;
      st.state = st.body ? 'ready' : 'failed';
      redrawCurrent();
      return st.body;
    });
    return st.busy;
  }

  function state() { mine(); return { state: st.state, body: st.body, at: st.at }; }

  function ensure() {
    mine();
    if (!st.busy) {
      var now = Date.now();
      if (st.state === 'idle') get(false);
      else if (st.body && now - st.at >= TTL && now - st.tried >= AGAIN) get(false);
      else if (st.state === 'offline' && online() && now - st.tried >= AGAIN) get(false);
    }
    return state();
  }

  // One index per answer, kept beside the answer it was built from (an answer is never changed once it arrived).
  var ixMemo = { body: null, byId: null };
  function indexOf(b) {
    if (!b || !Array.isArray(b.reviews)) return {};
    if (ixMemo.body !== b) {
      var by = {}, i, r;
      for (i = 0; i < b.reviews.length; i++) {
        r = b.reviews[i];
        if (r && r.id != null) by[String(r.id)] = r;
      }
      ixMemo = { body: b, byId: by };
    }
    return ixMemo.byId;
  }

  function reviewOf(b, id) { return id == null ? null : (indexOf(b)[String(id)] || null); }

  // A person the answer holds nothing about has no reviews in its 90 days: zeros, not "unknown" -- the answer is
  // there, and it says so.
  function personOf(b, id) {
    if (!b || !b.crew || typeof b.crew !== 'object' || id == null) return null;
    var e = Object.prototype.hasOwnProperty.call(b.crew, String(id)) ? b.crew[String(id)] : null;
    if (!e) return { n7: 0, n30: 0, n90: 0, low30: 0, counted: 0, avg: null, score: null, needsTalk: false, ids: [], reviews: [] };
    var ix = indexOf(b), out = [], i;
    for (i = 0; i < (e.ids || []).length; i++) if (ix[String(e.ids[i])]) out.push(ix[String(e.ids[i])]);
    var copy = {}, k;
    for (k in e) if (Object.prototype.hasOwnProperty.call(e, k)) copy[k] = e[k];
    copy.reviews = out;
    return copy;
  }

  function review(id) { mine(); return reviewOf(st.body, id); }
  function person(id) { mine(); return personOf(st.body, id); }

  function reset() { st = fresh(); }

  /* The connection back after "no connection": ask at once, rather than wait for the next draw to ask (a screen
   * nothing redraws would say "Needs a connection" with the signal back). The answer redraws the screen. */
  if (root && typeof root.addEventListener === 'function') {
    root.addEventListener('online', function () {
      if (st.state === 'offline' && !st.busy) get(false);
    });
  }

  var api = { get: get, state: state, ensure: ensure, person: person, review: review, reset: reset,
              personOf: personOf, reviewOf: reviewOf, TTL: TTL, AGAIN: AGAIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CrewRv = api;
})(typeof window !== 'undefined' ? window : this);
