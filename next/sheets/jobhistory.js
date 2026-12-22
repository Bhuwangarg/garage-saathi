/* Saathi Next -- Job history: every job card of one bus, or of every bus. Plain script, ES5; global NextJobHistory and the
 * sheet `jobHistory`. Words: prefix jh. Test: test_next_jobhistory.js (node), test_next_jobhistory_browser.js (one bus, in
 * Chrome), test_next_lookups_browser.js (every bus, in Chrome).
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 8; saathi-next-ui.md 7.4.2 for the bus sheet's "See all {n}".
 *
 * TWO WAYS IN. args { busId } is one bus, from the bus sheet's "See all {n}" (fleet.js busSpec). args {} is every bus, from
 * "Every job card" under the Yard's "Done today" (the slot `yardDone`, below); the workshop sheet draws the Yard's body, so
 * the owner and the storekeeper have the row there. With every bus on the list each row says which bus it is about.
 *
 * THE RULES ARE OTHER FILES'. Which cards a reader may see is NextJob.guard (a mechanic, the cards they are on);
 * where a card stands is NextJob.stage and NextJob.away, as the Yard reads them; what a search finds is the Yard's
 * own haystack (yard.js exports it) and the card's number. A copy of any of these would drift from its screen.
 *
 * THE SEARCH is kept per bus, and once for every bus, for the session, so the sheet opened again, or drawn again on the
 * desk when "Back to" returns to it, shows the same search. Its box stops its own `input` events: a search is not typing in
 * a form, and nothing above the box has to hear it (the kit and the desk leave a search box out of what they ask "Discard
 * this?" about too, kit.js typed). Only the region under the box is drawn again as someone types, once a frame, so the box
 * keeps its focus and the keyboard stays up.
 *
 * THREE THOUSAND CARDS. The cards are put in order once per open (listOf), and a card's text is made the first time a
 * search asks for it and kept with it, so a keystroke reads text and builds none. Both are made again only when the
 * records themselves were read again. */
var NextJobHistory = (function (root) {
  'use strict';

  W.register({
    jhTitleBus: { en: 'Job cards of {0}', hi: '{0} के जॉब कार्ड' },
    jhTitleAll: { en: 'Every job card', hi: 'सारे जॉब कार्ड' },
    jhSearchBus: { en: 'Fault, mechanic or card number', hi: 'खराबी, मैकेनिक या कार्ड नंबर' },
    jhCount: { en: '{0} job cards', hi: '{0} जॉब कार्ड' },
    jhCountOne: { en: '1 job card', hi: '1 जॉब कार्ड' },
    jhCountOf: { en: '{0} of {1} match', hi: '{1} में से {0} मिले' },
    jhInYard: { en: 'In the yard', hi: 'यार्ड में' },
    jhSignedOn: { en: 'signed off {0}', hi: '{0} को जाँचा गया' },
    jhWhat: { en: 'the job cards', hi: 'जॉब कार्ड' }
  });

  var CAP = 200;                                    // rows drawn, then "Show n more" adds as many again
  var STORES = ['jobcards', 'users', 'buses'];
  var kept = {};                                    // 'bus:' + busId, or 'all' -> the search typed, for the session

  function K() { return root.Kit; }
  function J() { return root.NextJob; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  /* what somebody wrote, or nothing: a field that holds no text is no text, never "[object Object]" */
  function words1(v) { return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/^\s+|\s+$/g, '') : ''; }
  function grouped(n) { return root.NextToday.util.group(n); }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function loaded(c) { return STORES.every(function (n) { return Array.isArray(c[n]); }); }
  function lastSync() {
    var T = root.NextToday;
    try { return T && T.util && T.util.lastSyncAt ? T.util.lastSyncAt() : null; } catch (e) { return null; }
  }
  function byIdOf(list) {
    var by = Object.create(null);
    J().live(list).forEach(function (x) { if (by[x.id] === undefined) by[x.id] = x; });
    return by;
  }

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* When the card was opened: createdAt, else enterAt, as the bus sheet orders its five. */
  function openedAt(c) { var a = num(c.createdAt); return a !== null ? a : num(c.enterAt); }
  function newestFirst(a, b) {
    if (a.at !== b.at) {
      if (a.at === null) return 1;
      if (b.at === null) return -1;
      return b.at - a.at;
    }
    return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
  }

  /* The cards this reader may see, of one bus or (busId null) of every bus, newest first: [{ c, id, at, users, buses,
     text }]. `users` and `buses` are the few records the card names, found once here: the Yard's haystack and the name
     helpers walk the lists they are given, and 3,000 cards over a hundred buses would be walked 3,000 times. */
  function listOf(cache, busId, me) {
    var j = J(), users = byIdOf(cache.users), buses = byIdOf(cache.buses), out = [];
    j.live(cache.jobcards).forEach(function (c) {
      if (busId !== null && String(c.busId) !== busId) return;
      if (!j.guard(c, me)) return;
      var us = [];
      j.crew(c).forEach(function (m) { if (users[m.userId]) us.push(users[m.userId]); });
      out.push({ c: c, id: String(c.id), at: openedAt(c), users: us, buses: buses[c.busId] ? [buses[c.busId]] : [], text: null });
    });
    return out.sort(newestFirst);
  }
  /* How many cards "Every job card" would open on: the Yard's row says it. */
  function countAll(cache, me) {
    var j = J();
    return j.live(cache.jobcards).filter(function (c) { return j.guard(c, me); }).length;
  }

  /* Every word typed is found in the card's text: the Yard's haystack (bus, fault, town, vendor, each mechanic and task,
     spaces dropped) and its number. */
  function words(q) { return String(q || '').toLowerCase().split(/\s+/).filter(Boolean); }
  function matches(e, ws) {
    if (e.text === null) e.text = root.NextYard.haystack(e.c, e.users, e.buses) + e.id.toLowerCase().replace(/\s+/g, '');
    for (var i = 0; i < ws.length; i++) if (e.text.indexOf(ws[i]) < 0) return false;
    return true;
  }

  /* Who has the card: the outside vendor it went to, else its first mechanic, else nobody yet. */
  function whoOf(e) {
    var vendor = words1(e.c.externalVendor);
    if (vendor) return vendor;
    var cr = J().crew(e.c);
    return cr.length ? (words1(J().nameOf(e.users, cr[0].userId)) || cr[0].userId) : tt('flYNobody');
  }

  /* Where the card stands, as the Yard says it: signed off, waiting for sign-off, away, or in our yard. */
  function badgeOf(c) {
    var st = J().stage(c).key;
    if (st === 'verified') return { text: tt('flJSigned'), tone: 'green' };
    if (st === 'done') return { text: tt('flJWaiting'), tone: 'blue' };
    if (J().away(c)) return { text: tt('flYSegAway'), tone: 'orange' };
    return { text: tt('jhInYard'), tone: 'grey' };
  }

  /* "3 Dec", or "3 Dec 2025" when not this year; nothing for a time that is no date. */
  function dayOf(ts, now) { return K().day(ts, new Date(ts).getFullYear() !== new Date(now).getFullYear()); }

  /* ===== Drawing =========================================================================================== */

  function rowHtml(e, every, now) {
    var K1 = K(), c = e.c, st = J().stage(c), parts = [];
    if (every) parts.push(words1(J().regOf(e.buses, c.busId)));
    if (e.at !== null) parts.push(dayOf(e.at, now));
    parts.push(whoOf(e));
    if (st.key === 'verified' && num(st.at) !== null) {
      var signed = dayOf(st.at, now);
      if (signed) parts.push(tt('jhSignedOn', [signed]));
    }
    var b = badgeOf(c);
    return K1.row({
      act: 'jhOpen', args: e.id, title: words1(c.problem) || tt('flYNoFault'),
      sub: { html: '<span class="sh-wrap">' + esc(parts.filter(Boolean).join(' \u00b7 ')) + '</span>' },
      right: { html: K1.badge(b.text, b.tone) }, chevron: true
    });
  }

  /* Under the search box: the count, the rows, Show more and the foot; or what stands in their place. `coming`: the first
     copy of the data is still arriving (app.js ctx.arriving), so what is not found may only not have come. */
  function regionHtml(all, every, now, q, limit, coming) {
    var K1 = K(), at = lastSync();
    var foot = at ? '<p class="k-foot">' + esc(tt('shUpdated', [K1.ago(at, now)])) + '</p>'
      : coming ? '' : '<p class="k-foot">' + esc(tt('shNotUpdated')) + '</p>';
    if (!all.length) return (coming ? K1.skeleton(5) : K1.empty({ icon: 'list', title: tt('n4FlNoHistory') })) + foot;
    var ws = words(q), hits = ws.length ? all.filter(function (e) { return matches(e, ws); }) : all;
    var n = ws.length ? tt('jhCountOf', [grouped(hits.length), grouped(all.length)]) : (all.length === 1 ? tt('jhCountOne') : tt('jhCount', [grouped(all.length)]));
    var out = '<p class="n4-count">' + esc(coming || n) + '</p>';
    if (!hits.length && coming) return out + K1.skeleton(3) + foot;
    if (!hits.length) return out + '<p class="k-foot">' + esc(tt('shNothing', [String(q).replace(/^\s+|\s+$/g, '')])) + '</p>' + foot;
    var shown = hits.slice(0, limit);
    out += '<div id="jh-list">' + K1.group({ rows: shown.map(function (e) { return rowHtml(e, every, now); }) }) + '</div>';
    if (hits.length > shown.length) {
      out += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="jhMore">' + esc(tt('shMore', [Math.min(CAP, hits.length - shown.length)])) + '</button>';
    }
    return out + foot;
  }

  function jobHistorySpec(args, ctx) {
    var K1 = K(), given = args && args.busId, every = given === undefined || given === null || given === '';
    var busId = every ? null : String(given), key = every ? 'all' : 'bus:' + busId;
    var title = every ? tt('jhTitleAll') : tt('jhTitleBus', [J().regOf(J().live(cacheNow().buses), busId)]);
    if (!ctx.can('viewJobs')) {
      return { name: 'jobHistory', title: title, detent: 'medium', body: K1.empty({ icon: 'lock', title: tt('shNoOpen'), sub: tt('shAsk') }) };
    }
    var limit = CAP, failed = false, redraw = null, ix = null;
    function again() { if (redraw) redraw(); }
    /* the list, kept until one of the three stores has been read again (v2/cache.js puts a new array then) */
    function list(c) {
      if (!ix || ix.cards !== c.jobcards || ix.users !== c.users || ix.buses !== c.buses) {
        ix = { cards: c.jobcards, users: c.users, buses: c.buses, list: listOf(c, busId, ctx.user) };
      }
      return ix.list;
    }
    function region() {
      var c = cacheNow();
      if (failed) return K1.error({ title: tt('shCouldNot', [tt('jhWhat')]), act: 'jhRetry' });
      if (!loaded(c)) return K1.skeleton(5);
      return regionHtml(list(c), every, ctx.now(), kept[key] || '', limit, ctx.arriving ? ctx.arriving(again) : '');
    }
    return {
      name: 'jobHistory', title: title, detent: 'large',
      /* The region is drawn by onOpen, from the state, and not here as well: when "Back to" returns to this entry the desk
         draws it again from its spec, with whatever body it had when it opened, and two hundred rows drawn twice is half
         the time an open takes. */
      body: K1.search({ id: 'jh-q', placeholder: tt(every ? 'flYSearch' : 'jhSearchBus') }) + '<div id="jh-out" data-control="jobhistory-list"></div>',
      onOpen: function (h) {
        var el = h.el;
        function draw() { var o = el.querySelector('#jh-out'); if (o) o.innerHTML = region(); }
        redraw = draw;
        function load() {
          Promise.resolve(ctx.load(STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); });
        }
        var box = el.querySelector('#jh-q'), typing = root.NextFleet.perFrame(draw);
        if (box) {
          box.value = kept[key] || '';
          box.addEventListener('input', function (ev) {
            ev.stopPropagation();
            kept[key] = box.value;
            limit = CAP;
            typing();
          });
        }
        K1.on(el, 'jhOpen', function (b) { ctx.open('job', { id: String(b.args) }, b); });
        K1.on(el, 'jhMore', function () { limit += CAP; draw(); });
        K1.on(el, 'jhRetry', function () { failed = false; draw(); load(); });
        draw();
        if (!loaded(cacheNow())) load();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('jobHistory', jobHistorySpec, { viewJobs: { id: 'jobhistory-list', where: 'sheet:jobHistory' } });
    App.slot('yardDone', { cap: 'viewJobs', sheet: 'jobHistory', icon: 'list', order: 10, control: 'yard-everyjob', args: function () { return {}; },
      title: function () { return tt('jhTitleAll'); },
      /* no number while the first copy is arriving: it would be the number of those that have come */
      right: function (ctx) { return ctx.arriving && ctx.arriving() ? null : grouped(countAll(cacheNow(), ctx.user)); } });
  }

  var api = { listOf: listOf, matches: matches, words: words, countAll: countAll, whoOf: whoOf, badgeOf: badgeOf, CAP: CAP, STORES: STORES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
