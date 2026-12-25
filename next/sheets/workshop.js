/* Saathi Next -- workshop and scoreboard. Plain script, ES5. Styles: next/sheets/workshop.css (prefix ws-). Words: prefix ws.
 * Owned by slice S6 of saathi-next-gaps (docs/v2/plan/saathi-next-gaps-ui.md section 9). Test: test_next_s6.js.
 *
 * Three sheets and three slot entries:
 *   workshop   Yard's own body in a sheet (NextYard.body): for the owner (Today's "In the workshop" tile) and the
 *              storekeeper (Counter's "Job cards" row). "New job card" is in the DOM only for addJob holders.
 *   mechBoard  every mechanic's open / away / sent back / days in the bay, v2 jobs.js workload(): a table on the desk,
 *              a row each on the phone. Never blended into one score (v2: "who should take this job" is not a question
 *              one score answers).
 *   myScore    the mechanic's own three figures. It reads the cards he is on and nothing else, so it cannot show another
 *              mechanic's row (v2 never gave a mechanic the Workload tab).
 *
 * RULES FROM v2/screens/jobs.js, re-implemented (jobs.js is not loaded in next/):
 *   - open is what the Open list shows (cards standing in our yard); a card away for repair is counted apart, as "away",
 *     never inside open (round 8, item 4).
 *   - a closed card's days in the bay is turnaround(): out minus enter when it carries both, else closed minus created;
 *     a card with neither is unknown, and a mechanic with no known card has "—", not 0.
 *   - sent back is the entries of `reworks` that name him, on a card he may since have left; for a card he is on, also
 *     what `reworkCount` has beyond the entries (the first app's button leaves no entry).
 *   - the window is 90 days. Open and away are standing now, so they are not windowed; sent back and days are counted
 *     over cards closed (else last touched) within the window. A card with no time at all is outside it: unknown is not
 *     zero, and it must not pull an average.
 *   - sorted by open, most first, then name (jobs.js workload()). */
var NextWorkshop = (function (root) {
  'use strict';

  W.register({
    wsShop: { en: 'In the workshop', hi: 'वर्कशॉप में' },
    wsOpenN: { en: '{0} open', hi: '{0} खुले' },
    wsNewJob: { en: 'New job card', hi: 'नया जॉब कार्ड' },
    wsCards: { en: 'Job cards', hi: 'जॉब कार्ड' },
    wsMechs: { en: 'Mechanics', hi: 'मैकेनिक' },
    ws90: { en: 'Last 90 days', hi: 'पिछले 90 दिन' },
    wsSub: { en: '{0} open · {1} away · {2} sent back', hi: '{0} खुले · {1} बाहर · {2} वापस भेजे' },
    wsDays: { en: '{0} d in the bay', hi: 'बे में {0} दिन' },
    wsColMech: { en: 'Mechanic', hi: 'मैकेनिक' },
    wsColOpen: { en: 'Open', hi: 'खुले' },
    wsColAway: { en: 'Away', hi: 'बाहर' },
    wsColBack: { en: 'Sent back', hi: 'वापस भेजे' },
    wsColDays: { en: 'Days in the bay', hi: 'बे में दिन' },
    wsNoMech: { en: 'No mechanics on the list', hi: 'सूची में कोई मैकेनिक नहीं' },
    wsScore: { en: 'Your score', hi: 'आपका स्कोर' },
    wsOpenNow: { en: 'Open now', hi: 'अभी खुले' },
    wsBack: { en: 'Sent back', hi: 'वापस भेजे' },
    wsAvg: { en: 'Days in the bay, on average', hi: 'बे में औसत दिन' },
    wsUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' }
  });

  var CAP = 200;                       // lists past 200 draw "Show n more"
  var WINDOW_MS = 90 * 86400000;
  var DAY_TENTHS = 8640000;            // ms in a tenth of a day: days are kept to one decimal, as jobs.js does

  function J() { return root.NextJob || null; }
  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function tt(id, a) { return W.t(id, a); }
  function live(l) { return (l || []).filter(function (x) { return x && !x._deleted; }); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. The two
     scoreboards are figures and nothing else, so over half the cards there is nothing of theirs to draw. */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* jobs.js turnaround(): null for a card not closed, or one that carries neither pair. */
  function turnaround(c) {
    if (!c || !J().closed(c)) return null;
    var enter = num(c.enterAt), out = num(c.outAt), done = num(c.closedAt), made = num(c.createdAt);
    if (enter !== null && out !== null && out >= enter) return out - enter;
    if (made !== null && done !== null && done >= made) return done - made;
    return null;
  }

  /* When a card counts for the window: closed, else last touched, else created. null: no time, so outside it. */
  function stamp(c) {
    var j = J();
    var at = j.closed(c) ? (num(c.closedAt) !== null ? num(c.closedAt) : j.stage(c).at) : null;
    if (at === null || at === undefined) at = num(c.updatedAt);
    if (at === null || at === undefined) at = num(c.createdAt);
    return at === undefined ? null : at;
  }

  /* The times a card was sent back with this mechanic on it. */
  function backFor(c, userId) {
    return (c.reworks || []).filter(function (r) { return r && r.crew && r.crew.indexOf(String(userId)) >= 0; });
  }

  /* One mechanic's figures over `cards` (every card, the own-cards rule is the caller's). `days` is null when no card
     in the window has a known turnaround. */
  function figures(cards, userId, now) {
    var j = J(), e = { open: 0, away: 0, back: 0, days: null }, spanMs = 0, spans = 0;
    function within(at) { return at !== null && now - at <= WINDOW_MS && at <= now + 86400000; }
    cards.forEach(function (c) {
      backFor(c, userId).forEach(function (r) { if (within(num(r.at))) e.back++; });
      if (!j.onJob(c, userId)) return;
      if (j.inYard(c)) e.open++;
      else if (j.away(c) && !j.closed(c)) e.away++;
      var at = stamp(c);
      if (!within(at)) return;
      var beyond = Number(c.reworkCount) - ((c.reworks && c.reworks.length) || 0);
      if (isFinite(beyond) && beyond > 0) e.back += beyond;
      var span = turnaround(c);
      if (span !== null) { spanMs += span; spans++; }
    });
    if (spans) e.days = Math.round(spanMs / spans / DAY_TENTHS) / 10;
    return e;
  }

  /* The board: every mechanic on the roll, even with no card (a mechanic who is idle is worth seeing). */
  function board(cache, now) {
    var c = cache || {}, cards = live(c.jobcards);
    return live(c.users).filter(function (u) { return u.role === 'mechanic'; }).map(function (u) {
      var f = figures(cards, u.id, now);
      return { id: String(u.id), name: u.name || String(u.id), open: f.open, away: f.away, back: f.back, days: f.days };
    }).sort(function (a, b) { return b.open - a.open || String(a.name).localeCompare(String(b.name)); });
  }

  /* The signed-in mechanic's own three figures, from the cards the own-cards rule lets him see. */
  function myFigures(cache, me, now) {
    var j = J(), c = cache || {};
    /* and a card he has left, for the times it was sent back while he was on it: nothing else of it counts */
    var mine = live(c.jobcards).filter(function (x) { return j.guard(x, me) || backFor(x, me.id).length > 0; });
    return figures(mine, me.id, now);
  }

  function daysText(d) {
    if (d === null || d === undefined) return '—';
    return root.fmt && root.fmt.oneDecimal ? root.fmt.oneDecimal(d) : (Math.round(d * 10) / 10).toFixed(1);
  }
  function loaded(cache) { return ['jobcards', 'users'].every(function (n) { return Array.isArray(cache[n]); }); }
  function lastSync() {
    var T = root.NextToday;
    try { return T && T.util && T.util.lastSyncAt ? T.util.lastSyncAt() : null; } catch (e) { return null; }
  }

  /* ===== Drawing =========================================================================================== */

  function boardPhone(list, shown) {
    var K1 = K();
    var rows = list.slice(0, shown).map(function (m) {
      return K1.row({
        act: 'wsMech', args: m.id, avatar: { id: m.id, name: m.name }, title: m.name,
        sub: { html: '<span class="sh-wrap">' + esc(tt('wsSub', [m.open, m.away, m.back])) + '</span>' },
        right: m.days === null ? '—' : tt('wsDays', [daysText(m.days)]), chevron: true
      });
    });
    return K1.group({ rows: rows });
  }

  function boardTable(list, shown) {
    var head = '<tr><th scope="col">' + esc(tt('wsColMech')) + '</th><th scope="col">' + esc(tt('wsColOpen')) + '</th><th scope="col">' + esc(tt('wsColAway')) +
      '</th><th scope="col">' + esc(tt('wsColBack')) + '</th><th scope="col">' + esc(tt('wsColDays')) + '</th></tr>';
    var body = list.slice(0, shown).map(function (m) {
      return '<tr data-act="wsMech" data-args="' + esc(m.id) + '" tabindex="0"><td>' + esc(m.name) + '</td><td>' + m.open + '</td><td>' + m.away + '</td><td>' + m.back +
        '</td><td>' + esc(daysText(m.days)) + '</td></tr>';
    }).join('');
    return '<table class="ws-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
  }

  function boardHtml(cache, now, shown) {
    var K1 = K(), list = board(cache, now);
    if (!list.length) return K1.group({ rows: [K1.row({ title: { html: '<span class="k-muted">' + esc(tt('wsNoMech')) + '</span>' } })] });
    var more = list.length > shown
      ? K1.group({ rows: [K1.row({ act: 'wsMore', title: tt('shMore', [list.length - shown]) })] }) : '';
    return '<div data-control="mechboard-list"><div class="ws-phone">' + boardPhone(list, shown) + '</div><div class="ws-desk">' + boardTable(list, shown) + '</div></div>' + more;
  }

  function denied() {
    return '<p class="k-foot">' + esc(tt('shNoOpen')) + '</p><p class="k-foot">' + esc(tt('shAsk')) + '</p>';
  }

  /* mechBoard: the scoreboard is not a mechanic's (v2 tabsFor): the cap alone would let one in, so the role is asked too. */
  function mechBoardSpec(args, ctx) {
    var K1 = K(), shown = CAP;
    var ok = ctx.can('viewScoreboard') && ctx.role !== 'mechanic';
    function html() { var c = cacheNow(), coming = arriving(ctx); return loaded(c) && !coming ? boardHtml(c, ctx.now(), shown) : K1.skeleton(3); }
    return {
      name: 'mechBoard', title: tt('wsMechs'), sub: tt('ws90'), detent: 'large', body: ok ? html() : denied(),
      onOpen: function (h) {
        if (!ok) return;
        K1.on(h.el, 'wsMech', function (b) { ctx.open('yardMech', { id: String(b.args) }, b); });
        K1.on(h.el, 'wsMore', function () { shown += CAP; h.update(html()); });
        /* a table row is not a button: Enter does what a tap does */
        h.el.addEventListener('keydown', function (ev) {
          var t = ev.target;
          if (ev.key === 'Enter' && t && t.getAttribute && t.getAttribute('data-act') === 'wsMech' && t.click) t.click();
        });
        if (!loaded(cacheNow())) ctx.load(['jobcards', 'users']).then(function () { h.update(html()); }, function () {});
      }
    };
  }

  /* workshop: Yard's body, drawn into the sheet's own body element with a view of its own. */
  function workshopSpec(args, ctx) {
    var K1 = K(), view = { seg: 'yard', filter: null, q: '' }, open = null;
    var Y = root.NextYard;
    function openN() {
      var c = cacheNow();
      return arriving(ctx, paint) || (Array.isArray(c.jobcards) ? tt('wsOpenN', [Y.counts(c, ctx.now(), ctx.user).cards]) : '');
    }
    function paint() {
      if (!open) return;
      var head = ctx.can('addJob') ? '<div class="fl-cta">' + K1.button({ label: tt('wsNewJob'), icon: 'plus', act: 'wsNew', control: 'workshop-new' }) + '</div>' : '';
      Y.body(open.querySelector('.k-sheet-body'), ctx, { view: view, head: head, redraw: paint, renew: true });
      var sub = open.querySelector('.k-sheet-sub');
      if (sub) sub.textContent = openN();
    }
    return {
      name: 'workshop', title: tt('wsShop'), sub: openN(), detent: 'large', body: '', fresh: paint,
      onOpen: function (h) {
        var el = h.el.querySelector('.k-sheet-body');
        open = h.el;
        paint();
        K1.on(el, 'wsNew', function (b) { ctx.open('newJob', {}, b); });
      }
    };
  }

  /* myScore: three rows, his own figures only. */
  function myScoreSpec(args, ctx) {
    var K1 = K(), me = ctx.user || {};
    function html() {
      var c = cacheNow(), coming = arriving(ctx);
      if (!loaded(c) || coming) return K1.skeleton(3);
      var f = myFigures(c, me, ctx.now());
      var fig = function (v) { return { html: '<span class="ws-fig">' + esc(v) + '</span>' }; };
      var at = lastSync();
      return K1.group({ rows: [
        K1.row({ title: tt('wsOpenNow'), right: fig(String(f.open)) }),
        K1.row({ title: tt('wsBack'), right: fig(String(f.back)) }),
        K1.row({ title: tt('wsAvg'), right: fig(daysText(f.days)) })
      ] }) + (at ? '<p class="k-foot">' + esc(tt('wsUpdated', [K1.ago(at, ctx.now())])) + '</p>' : '');
    }
    return {
      name: 'myScore', title: tt('wsScore'), sub: tt('ws90'), detent: 'medium', body: html(),
      onOpen: function (h) { if (!loaded(cacheNow())) ctx.load(['jobcards', 'users']).then(function () { h.update(html()); }, function () {}); }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('workshop', workshopSpec, { viewJobs: { id: 'workshop-body', where: 'sheet:workshop' } });
    App.defineSheet('mechBoard', mechBoardSpec, { viewScoreboard: { id: 'mechboard-list', where: 'sheet:mechBoard' } });
    App.defineSheet('myScore', myScoreSpec);
    App.slot('yardMech', { cap: 'viewScoreboard', sheet: 'mechBoard', link: true, order: 10,
      title: function (ctx) { return ctx.role === 'mechanic' ? null : tt('seeAll'); } });
    App.slot('myworkFoot', { cap: 'viewJobs', sheet: 'myScore', icon: 'trend', order: 10, title: function () { return tt('wsScore'); } });
    App.slot('counterMore', { cap: 'viewJobs', sheet: 'workshop', icon: 'list', order: 40, title: function () { return tt('wsCards'); } });
  }

  var api = { board: board, figures: figures, myFigures: myFigures, turnaround: turnaround, daysText: daysText, CAP: CAP, WINDOW_MS: WINDOW_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
