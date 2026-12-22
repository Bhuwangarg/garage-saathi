/* Saathi Next -- Job history: every job card of one bus. Plain script, ES5; global NextJobHistory and the sheet
 * `jobHistory`. Words: prefix jh. Test: test_next_jobhistory.js (node), test_next_jobhistory_browser.js (Chrome).
 * Spec: saathi-next-ui.md 7.4.2, the bus sheet's "HISTORY (last 5 jobs; 'See all {n}' -> sheet)". The bus sheet
 * stopped at the five and nothing led to the rest (gaps sweep, A3). The look is saathi-next-parity-ui.md section 8,
 * for one bus.
 *
 * WHAT IS BUILT. The bus sheet's "See all {n}" (fleet.js busSpec, args { busId }) opens this. Section 8's every-bus
 * mode and its Yard entry (`yardDone`) are not built here: nothing opens them yet.
 *
 * THE RULES ARE OTHER FILES'. Which cards a reader may see is NextJob.guard (a mechanic, the cards they are on);
 * where a card stands is NextJob.stage and NextJob.away, as the Yard reads them; what a search finds is the Yard's
 * own haystack (yard.js exports it) and the card's number. A copy of any of these would drift from its screen.
 *
 * THE SEARCH is kept per bus for the session, so the sheet opened again, or drawn again on the desk when "Back to"
 * returns to it, shows the same search. Its box stops its own `input` events: a search is not typing in a form, and
 * nothing above the box has to hear it (the kit and the desk leave a search box out of what they ask "Discard this?"
 * about too, kit.js typed). Only the region under the box is drawn again as someone types, so the box keeps its focus
 * and the keyboard stays up. Each keystroke draws the list at once, not once a frame as the parity plan's section 4.4
 * asks: one bus's cards are a short list. That cost was not measured on the office's PCs; the every-bus mode, if it is
 * built, is where it would matter. */
var NextJobHistory = (function (root) {
  'use strict';

  W.register({
    jhTitleBus: { en: 'Job cards of {0}', hi: '{0} के जॉब कार्ड' },
    jhSearchBus: { en: 'Fault, mechanic or card number', hi: 'खराबी, मैकेनिक या कार्ड नंबर' },
    jhCount: { en: '{0} job cards', hi: '{0} जॉब कार्ड' },
    jhCountOne: { en: '1 job card', hi: '1 जॉब कार्ड' },
    jhCountOf: { en: '{0} of {1} match', hi: '{1} में से {0} मिले' },
    jhInYard: { en: 'In the yard', hi: 'यार्ड में' },
    jhSignedOn: { en: 'signed off {0}', hi: '{0} को जाँचा गया' },
    jhWhat: { en: 'the job cards', hi: 'जॉब कार्ड' },
    jhUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' }
  });

  var CAP = 200;                                    // rows drawn, then "Show n more" adds as many again
  var STORES = ['jobcards', 'users', 'buses'];
  var kept = {};                                    // busId -> the search typed, for the session

  function K() { return root.Kit; }
  function J() { return root.NextJob; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function loaded(c) { return STORES.every(function (n) { return Array.isArray(c[n]); }); }
  function lastSync() {
    var T = root.NextToday;
    try { return T && T.util && T.util.lastSyncAt ? T.util.lastSyncAt() : null; } catch (e) { return null; }
  }

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* When the card was opened: createdAt, else enterAt, as the bus sheet orders its five. */
  function openedAt(c) { var a = num(c.createdAt); return a !== null ? a : num(c.enterAt); }
  function newestFirst(a, b) {
    var x = openedAt(a), y = openedAt(b);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    }
    return String(a.id) < String(b.id) ? -1 : (String(a.id) > String(b.id) ? 1 : 0);
  }

  /* The bus's cards this reader may see, newest first. */
  function cardsOf(cache, busId, me) {
    var j = J();
    return j.live(cache.jobcards).filter(function (c) { return String(c.busId) === String(busId) && j.guard(c, me); }).sort(newestFirst);
  }

  /* Every word typed is found in the card's text: the Yard's haystack (bus, fault, town, vendor, each mechanic and task,
     spaces dropped) and its number. */
  function words(q) { return String(q || '').toLowerCase().split(/\s+/).filter(Boolean); }
  function matches(c, ws, users, buses) {
    var text = root.NextYard.haystack(c, users, buses) + String(c.id).toLowerCase().replace(/\s+/g, '');
    return ws.every(function (w) { return text.indexOf(w) >= 0; });
  }

  /* Who has the card: the outside vendor it went to, else its first mechanic, else nobody yet. */
  function whoOf(c, users) {
    var vendor = String(c.externalVendor || '').replace(/^\s+|\s+$/g, '');
    if (vendor) return vendor;
    var cr = J().crew(c);
    return cr.length ? (J().nameOf(users, cr[0].userId) || cr[0].userId) : tt('flYNobody');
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

  function rowHtml(c, users, now) {
    var K1 = K(), st = J().stage(c), at = openedAt(c), parts = [];
    var opened = at === null ? '' : dayOf(at, now);
    if (opened) parts.push(opened);
    parts.push(whoOf(c, users));
    if (st.key === 'verified' && num(st.at) !== null) {
      var signed = dayOf(st.at, now);
      if (signed) parts.push(tt('jhSignedOn', [signed]));
    }
    var b = badgeOf(c), fault = String(c.problem == null ? '' : c.problem).replace(/^\s+|\s+$/g, '');
    return K1.row({
      act: 'jhOpen', args: String(c.id), title: fault || tt('flYNoFault'),
      sub: { html: '<span class="sh-wrap">' + esc(parts.join(' \u00b7 ')) + '</span>' },
      right: { html: K1.badge(b.text, b.tone) }, chevron: true
    });
  }

  /* Under the search box: the count, the rows, Show more and the foot; or what stands in their place. `coming`: the first
     copy of the data is still arriving (app.js ctx.arriving), so what is not found may only not have come. */
  function regionHtml(cache, busId, ctx, q, limit, coming) {
    var K1 = K(), now = ctx.now(), users = J().live(cache.users), buses = J().live(cache.buses);
    var all = cardsOf(cache, busId, ctx.user), at = lastSync();
    var foot = at ? '<p class="k-foot">' + esc(tt('jhUpdated', [K1.ago(at, now)])) + '</p>' : '';
    if (!all.length) return (coming ? K1.skeleton(5) : K1.empty({ icon: 'list', title: tt('n4FlNoHistory') })) + foot;
    var ws = words(q), hits = ws.length ? all.filter(function (c) { return matches(c, ws, users, buses); }) : all;
    var n = ws.length ? tt('jhCountOf', [hits.length, all.length]) : (all.length === 1 ? tt('jhCountOne') : tt('jhCount', [all.length]));
    var out = '<p class="n4-count">' + esc(coming || n) + '</p>';
    if (!hits.length && coming) return out + K1.skeleton(3) + foot;
    if (!hits.length) return out + '<p class="k-foot">' + esc(tt('shNothing', [String(q).replace(/^\s+|\s+$/g, '')])) + '</p>' + foot;
    var shown = hits.slice(0, limit);
    out += '<div id="jh-list">' + K1.group({ rows: shown.map(function (c) { return rowHtml(c, users, now); }) }) + '</div>';
    if (hits.length > shown.length) {
      out += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="jhMore">' + esc(tt('shMore', [Math.min(CAP, hits.length - shown.length)])) + '</button>';
    }
    return out + foot;
  }

  function jobHistorySpec(args, ctx) {
    var K1 = K(), busId = String(args && args.busId != null ? args.busId : '');
    var title = tt('jhTitleBus', [J().regOf(J().live(cacheNow().buses), busId)]);
    if (!ctx.can('viewJobs')) {
      return { name: 'jobHistory', title: title, detent: 'medium', body: K1.empty({ icon: 'lock', title: tt('shNoOpen'), sub: tt('shAsk') }) };
    }
    var limit = CAP, failed = false, redraw = null;
    function again() { if (redraw) redraw(); }
    function region() {
      var c = cacheNow();
      if (failed) return K1.error({ title: tt('shCouldNot', [tt('jhWhat')]), act: 'jhRetry' });
      if (!loaded(c)) return K1.skeleton(5);
      return regionHtml(c, busId, ctx, kept[busId] || '', limit, ctx.arriving ? ctx.arriving(again) : '');
    }
    return {
      name: 'jobHistory', title: title, detent: 'large',
      body: K1.search({ id: 'jh-q', placeholder: tt('jhSearchBus') }) + '<div id="jh-out" data-control="jobhistory-list">' + region() + '</div>',
      /* The search box and the region under it are set again here from the state, not left as `body` drew them: when
         "Back to" returns to this entry, the desk draws it again from its spec, with the body it had when it opened. */
      onOpen: function (h) {
        var el = h.el;
        function draw() { var o = el.querySelector('#jh-out'); if (o) o.innerHTML = region(); }
        redraw = draw;
        function load() {
          Promise.resolve(ctx.load(STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); });
        }
        var box = el.querySelector('#jh-q');
        if (box) {
          box.value = kept[busId] || '';
          box.addEventListener('input', function (ev) {
            ev.stopPropagation();
            kept[busId] = box.value;
            limit = CAP;
            draw();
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
  }

  var api = { cardsOf: cardsOf, matches: matches, words: words, whoOf: whoOf, badgeOf: badgeOf, CAP: CAP, STORES: STORES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
