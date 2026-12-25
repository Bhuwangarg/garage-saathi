/* Saathi Next -- the supervisor's Yard. Plain script, ES5; global NextYard and the screen `yard`, and the sheet
 * `yardMech` ("Open cards of {name}"). Styles: next/screens/floor.css. Test: test_next_floor.js.
 * Spec: saathi-next-ui.md 7.5.1, saathi-next-ux.md "Supervisor". Look: docs/v2/plan/juice/floor.html, screen 1.
 *
 * RULES FROM v2, re-implemented (v2/screens/jobs.js is not loaded; the card rules come from NextJob, jobcard.js):
 *   - which segment a card is in: jobs.js matches(). The yard is what stands IN OUR YARD (not closed, not away); "Away"
 *     is where the bus IS (`outside`), not who did the work; a closed card is Done.
 *   - the order: jobs.js byEnter() -- oldest first, a card with no enter time last (unknown is not zero) -- and for a
 *     closed card jobs.js byClosedNewest().
 *   - the search covers every card of the segment, not only the rows drawn: jobs.js cardText() (bus, fault, each
 *     mechanic, the town and the vendor).
 *   - "buses standing" counts BUSES, not cards (jobs.js busesOf(): Today counts buses and this screen counted cards, so
 *     two numbers were drawn for one yard).
 *   - how long a bus has been away: Outside.awayDays (v2/outside.js), floored so a row cannot read 14 before the
 *     overdue limit has been crossed (jobs.js awayDaysOf()).
 *   - open jobs per mechanic: jobs.js workload() -- OPEN is what the Open list shows (cards away are not counted).
 * Juice shows two lines per card (bus and age, fault and mechanic); the state words the spec adds (not started, waiting
 * for a part) are a small badge row that is drawn only when there is something to say. */
var NextYard = (function (root) {
  'use strict';

  W.register({
    flYTitle: { en: 'Yard', hi: 'यार्ड' },
    flYSub: { en: '{0} buses in the workshop', hi: 'वर्कशॉप में {0} बसें' },
    flYSubOne: { en: '1 bus in the workshop', hi: 'वर्कशॉप में 1 बस' },
    flYNew: { en: 'New job card', hi: 'नया जॉब कार्ड' },
    flYSearch: { en: 'Bus, fault or mechanic', hi: 'बस, खराबी या मैकेनिक' },
    flYSegYard: { en: 'In the yard', hi: 'यार्ड में' },
    flYSegAway: { en: 'Away', hi: 'बाहर' },
    flYSegDone: { en: 'Done today', hi: 'आज पूरे' },
    flYChipNot: { en: 'Not started', hi: 'शुरू नहीं' },
    flYChipStarted: { en: 'Started', hi: 'शुरू हुए' },
    flYChipPart: { en: 'Need a part', hi: 'पुर्ज़ा चाहिए' },
    flYEmptyYard: { en: 'No buses standing', hi: 'कोई बस खड़ी नहीं है' },
    flYEmptyFilter: { en: 'Nothing under {0}.', hi: '{0} में कुछ नहीं है।' },
    flYEmptyAway: { en: 'Nothing is away for repair.', hi: 'कोई बस मरम्मत पर बाहर नहीं है।' },
    flYEmptyDone: { en: 'Nothing finished today yet.', hi: 'आज अभी कुछ पूरा नहीं हुआ।' },
    flYEmptyFound: { en: 'Nothing matches that.', hi: 'इससे कुछ नहीं मिला।' },
    flYMechanics: { en: 'Mechanics', hi: 'मैकेनिक' },
    flYNoMech: { en: 'No mechanics on the roll', hi: 'रोल पर कोई मैकेनिक नहीं' },
    flYOpenN: { en: '{0} open jobs', hi: '{0} खुले जॉब' },
    flYOpenOne: { en: '1 open job', hi: '1 खुला जॉब' },
    flYMechTitle: { en: 'Open cards of {0}', hi: '{0} के खुले कार्ड' },
    flYMechNone: { en: 'No open cards', hi: 'कोई खुला कार्ड नहीं' },
    flYAwayDays: { en: '{0} d away', hi: '{0} दिन से बाहर' },
    flYAwayNoDate: { en: 'Away', hi: 'बाहर' },
    flYDoneBy: { en: 'Done at {0} by {1}', hi: '{0} बजे {1} ने पूरा किया' },
    flYDoneAt: { en: 'Done at {0}', hi: '{0} बजे पूरा' },
    flYNoFault: { en: 'No fault written', hi: 'खराबी लिखी नहीं' },
    flYNobody: { en: 'Nobody yet', hi: 'अभी कोई नहीं' },
    flYMore: { en: 'Showing {0} of {1}. Search to narrow it.', hi: '{1} में से {0} दिख रहे हैं। छोटा करने के लिए खोजें।' },
    flYLoadFail: { en: 'Could not load the yard', hi: 'यार्ड नहीं खुला' }
  });

  var CAP = 200;               // v2/screens/jobs.js YARD_CAP: lists are windowed past 200
  var STORES = ['jobcards', 'buses', 'users'];

  function J() { return root.NextJob || null; }
  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function tt(id, a) { return W.t(id, a); }
  function live(l) { return (l || []).filter(function (x) { return x && !x._deleted; }); }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. A yard with
     no bus in it may only be one whose cards have not come, so nothing here is called empty and nothing is counted. */
  function arriving(ctx) { return ctx.arriving ? ctx.arriving() : ''; }
  function byId(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function numOr(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function nameOf(users, id) { var u = byId(users, id); return u ? (u.name || u.id) : ''; }
  function regOf(buses, id) { var b = byId(buses, id); return b ? (b.regNo || b.id) : String(id == null ? '' : id); }

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* jobs.js matches(): `which` is 'yard', 'away' or 'done'. */
  function inSegment(c, which) {
    var j = J();
    if (which === 'done') return j.closed(c);
    if (which === 'away') return j.away(c) && !j.closed(c);
    return j.inYard(c);
  }

  /* jobs.js byEnter(): oldest first, no time last. */
  function byAge(a, b) {
    var x = J().cardAt(a), y = J().cardAt(b);
    if (x === null && y === null) return String(a.id).localeCompare(String(b.id));
    if (x === null) return 1;
    if (y === null) return -1;
    return x - y || String(a.id).localeCompare(String(b.id));
  }
  /* jobs.js byClosedNewest(). */
  function closedAt(c) { return J().stage(c).at; }
  function byClosed(a, b) {
    var x = closedAt(a), y = closedAt(b);
    if (x === null && y === null) return byAge(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x || String(a.id).localeCompare(String(b.id));
  }

  /* jobs.js cardText(), lower-cased, spaces dropped so "RJ14PA4161" finds "RJ14 PA 4161". */
  function haystack(c, users, buses) {
    var parts = [regOf(buses, c.busId), c.problem, c.outsideCity, c.externalVendor];
    J().crew(c).forEach(function (m) { parts.push(nameOf(users, m.userId), m.task); });
    return parts.join(' ').toLowerCase().replace(/\s+/g, '');
  }

  function cardsOf(cache, me) {
    var j = J();
    return live(cache.jobcards).filter(function (c) { return j.guard(c, me || { id: 'x', role: 'supervisor' }); });
  }

  /* The rows of one segment. `opts` is { q: search text, filter: 'notStarted' | 'started' | 'part' | null, me }.
     Each row is plain data: the screen draws it, the test reads it. */
  function rows(cache, segment, now, opts) {
    var j = J(), o = opts || {}, c = cache || {};
    var users = live(c.users), buses = live(c.buses);
    var today = j.istDay(now);
    var q = String(o.q || '').toLowerCase().replace(/\s+/g, '');
    var list = cardsOf(c, o.me).filter(function (x) { return inSegment(x, segment); });
    if (segment === 'done') list = list.filter(function (x) { var at = closedAt(x); return at !== null && j.istDay(at) === today; });
    if (segment === 'yard' && o.filter) {
      list = list.filter(function (x) {
        var st = j.stage(x).key;
        if (o.filter === 'notStarted') return st === 'notStarted';
        if (o.filter === 'started') return st === 'working';
        return j.hasRequested(x);
      });
    }
    if (q) list = list.filter(function (x) { return haystack(x, users, buses).indexOf(q) >= 0; });
    list.sort(segment === 'done' ? byClosed : byAge);
    return list.map(function (x) { return rowOf(x, segment, now, users, buses); });
  }

  function rowOf(c, segment, now, users, buses) {
    var j = J(), cr = j.crew(c), st = j.stage(c);
    var who = cr.length ? nameOf(users, cr[0].userId) || cr[0].userId : '';
    var row = {
      id: c.id, busId: c.busId, reg: regOf(buses, c.busId), fault: c.problem || '', who: who, whoId: cr.length ? cr[0].userId : null,
      stage: st.key, part: !st.closed && j.hasRequested(c), back: j.sentBack(c), high: c.priority === 'high', age: null, tone: 'fresh', pill: ''
    };
    if (segment === 'away') {
      /* jobs.js viewRow() for an away card: it answers WHERE, not how long it stood in our yard. */
      var days = awayDays(c, now);
      var place = String(c.outsideCity || '').replace(/^\s+|\s+$/g, '');
      var vendor = String(c.externalVendor || '').replace(/^\s+|\s+$/g, '');
      row.days = days;
      row.tone = days !== null && days >= overdue() ? 'old' : 'warn';
      row.pill = days === null ? tt('flYAwayNoDate') : tt('flYAwayDays', [days]);
      row.meta = [place, vendor].filter(Boolean).join(' · ') || row.fault;
      return row;
    }
    if (segment === 'done') {
      var at = st.at;
      row.badge = st.key === 'verified' ? { text: tt('flJSigned'), tone: 'green' } : { text: tt('flJWaiting'), tone: 'blue' };
      var done = at === null ? '' : (who ? tt('flYDoneBy', [j.clock(at), who]) : tt('flYDoneAt', [j.clock(at)]));
      row.meta = [row.fault, done].filter(Boolean).join(' · ');
      return row;
    }
    var at2 = j.cardAt(c);
    row.age = at2 === null ? null : Math.max(now - at2, 0);
    row.tone = j.ageTone(row.age);
    row.pill = row.age === null ? '—' : j.ageText(row.age);
    row.meta = [row.fault || tt('flYNoFault'), who || tt('flYNobody')].join(' · ');
    return row;
  }

  function awayDays(c, now) {
    var O = root.Outside;
    var d = O && typeof O.awayDays === 'function' ? O.awayDays(c, now) : null;
    return d === null || d === undefined || !isFinite(d) ? null : Math.floor(d);
  }
  function overdue() { return (root.Outside && root.Outside.OVERDUE_DAYS) || 14; }

  /* Header and chip figures. `buses` counts buses (busesOf), `chips` count cards. */
  function counts(cache, now, me) {
    var j = J(), c = cache || {};
    var yard = cardsOf(c, me).filter(function (x) { return j.inYard(x); });
    var seen = {}, buses = 0;
    yard.forEach(function (x) {
      if (x.busId === null || x.busId === undefined || x.busId === '' || seen[String(x.busId)]) return;
      seen[String(x.busId)] = true; buses++;
    });
    return {
      buses: buses, cards: yard.length,
      notStarted: yard.filter(function (x) { return j.stage(x).key === 'notStarted'; }).length,
      started: yard.filter(function (x) { return j.stage(x).key === 'working'; }).length,
      part: yard.filter(function (x) { return j.hasRequested(x); }).length
    };
  }

  /* jobs.js workload(): every mechanic on the roll, with the cards standing in the yard they are on. A mechanic with no
     open card is still listed ("Mechanics all", ui.md 7.5.1). */
  function mechanics(cache) {
    var j = J(), c = cache || {};
    var open = {};
    live(c.jobcards).forEach(function (x) {
      if (!j.inYard(x)) return;
      j.crew(x).forEach(function (m) { open[m.userId] = (open[m.userId] || 0) + 1; });
    });
    return live(c.users).filter(function (u) { return u.role === 'mechanic'; }).map(function (u) {
      return { id: String(u.id), name: u.name || u.id, open: open[u.id] || 0 };
    }).sort(function (a, b) { return b.open - a.open || String(a.name).localeCompare(String(b.name)); });
  }

  /* ===== Drawing =========================================================================================== */

  var view = { seg: 'yard', filter: null, q: '' };

  function cardHtml(r, segment) {
    var K1 = K(), top, badges = '';
    if (segment === 'done') top = K1.badge(r.badge.text, r.badge.tone);
    else top = '<span class="fl-pill fl-pill-' + r.tone + '">' + esc(r.pill) + '</span>';
    if (r.back) badges += K1.badge(tt('rwBadge'), 'orange');
    if (segment === 'yard') {
      if (r.stage === 'notStarted') badges += K1.badge(tt('flJNotStarted'), 'red');
      if (r.part) badges += K1.badge(tt('flJWaitPart'), 'orange');
      if (r.high) badges += K1.badge(tt('flJHigh'), 'red');
    }
    return '<button type="button" class="fl-card k-press" data-act="flOpen" data-args="' + esc(r.id) + '">' +
      '<span class="fl-card-top"><span class="fl-bus">' + esc(r.reg) + '</span>' + top + '</span>' +
      (segment === 'yard'
        /* the mechanic is the part a supervisor looks for, so the fault is what gives way to the ellipsis */
        ? '<span class="fl-meta"><span class="fl-meta-f">' + esc(r.fault || tt('flYNoFault')) + '</span><span class="fl-meta-w">' + esc(' \u00b7 ' + (r.who || tt('flYNobody'))) + '</span></span>'
        : '<span class="fl-meta fl-meta-t">' + esc(r.meta) + '</span>') +
      (badges ? '<span class="fl-badges">' + badges + '</span>' : '') + '</button>';
  }

  var FILTER_WORD = { notStarted: 'flYChipNot', started: 'flYChipStarted', part: 'flYChipPart' };

  function listHtml(cache, now, ctx, view, coming) {
    var K1 = K(), seg = view.seg, me = ctx.user;
    var all = rows(cache, seg, now, { q: view.q, filter: view.filter, me: me });
    if (!all.length && coming) return K1.skeleton(3);
    if (!all.length) {
      var sure = !view.q && !view.filter;
      if (view.q) return '<p class="k-foot fl-empty">' + esc(tt('flYEmptyFound')) + '</p>';
      if (view.filter) return '<p class="k-foot fl-empty">' + esc(tt('flYEmptyFilter', [tt(FILTER_WORD[view.filter])])) + '</p>';
      if (seg === 'yard' && sure) return K1.group({ rows: [K1.row({ icon: { name: 'check-circle', tone: 'green' }, title: tt('flYEmptyYard') })] });
      return '<p class="k-foot fl-empty">' + esc(tt(seg === 'away' ? 'flYEmptyAway' : 'flYEmptyDone')) + '</p>';
    }
    var shown = all.slice(0, CAP);
    return '<div class="fl-cards">' + shown.map(function (r) { return cardHtml(r, seg); }).join('') + '</div>' +
      (all.length > CAP ? '<p class="k-foot">' + esc(tt('flYMore', [CAP, all.length])) + '</p>' : '');
  }

  function openWord(n) { return n === 1 ? tt('flYOpenOne') : tt('flYOpenN', [n]); }

  function mechHtml(cache, ctx) {
    var K1 = K(), ms = mechanics(cache), coming = arriving(ctx);
    if (!ms.length && coming) return '';
    /* S6's "See all" is the head's link (slot yardMech, link: true); null for anyone who does not hold its cap */
    var link = typeof App !== 'undefined' && App.slotRows ? App.slotLink('yardMech', ctx) : null;
    var head = link ? { title: tt('flYMechanics'), link: link } : tt('flYMechanics');
    if (!ms.length) return K1.group({ head: head, rows: [K1.row({ title: { html: '<span class="k-muted">' + esc(tt('flYNoMech')) + '</span>' } })] });
    return K1.group({
      head: head,
      rows: ms.map(function (m) {
        return K1.row({ act: 'flMech', args: m.id, avatar: { id: m.id, name: m.name }, title: m.name, right: coming ? '' : openWord(m.open), chevron: true });
      })
    });
  }

  var asked = {}, askedOf = null;              // of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow)
  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensureLoaded(ctx, redraw) {
    var key = ctx.user ? ctx.user.id : '';
    if (askedOf !== copyNow()) asked = {};
    if (asked[key]) return;
    var here = asked, load = ctx.load(STORES);
    here[key] = true;
    askedOf = copyNow();                       // after the asking: that begins a new copy itself when another person's was open
    load.then(function () { redraw(); }, function () { here[key] = false; });
  }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }

  /* The Yard below its header: search, segments, chips, the cards, the Mechanics group. Drawn into `el` and wired there,
     so the screen and S6's `workshop` sheet (next/sheets/workshop.js) share one body. `o.view` is the state of the
     segment, filter and search (the sheet keeps its own, so opening it does not move the screen's), `o.redraw` repaints
     the host (the sheet redraws only itself), `o.head` is html drawn above the search (the screen's header). */
  function body(el, ctx, o) {
    var K1 = K(), opts = o || {}, v = opts.view || view, redraw = opts.redraw || ctx.redraw;
    var cache = cacheNow(), now = ctx.now(), u = ctx.user || {};
    ensureLoaded(ctx, redraw);
    var loaded = STORES.every(function (n) { return Array.isArray(cache[n]); });
    var n = counts(cache, now, u), coming = arriving(ctx);
    var segs = [{ id: 'yard', label: tt('flYSegYard') }];
    if (ctx.can('outsideJob')) segs.push({ id: 'away', label: tt('flYSegAway') });
    segs.push({ id: 'done', label: tt('flYSegDone') });
    if (!segs.some(function (s) { return s.id === v.seg; })) v.seg = 'yard';
    var list = function () { return listHtml(cacheNow(), ctx.now(), ctx, v, arriving(ctx)); };

    var html = '<div class="fl fl-yard">' + (opts.head || '') + K1.search({ id: 'fl-yard-q', placeholder: tt('flYSearch') });
    html += K1.segmented({ id: 'flSeg', items: segs, on: v.seg }).replace('data-args="away"', 'data-args="away" data-control="yard-seg-away"');
    if (v.seg === 'yard') {
      html += K1.chips({ id: 'flChip', on: v.filter, items: [
        { id: 'notStarted', label: tt('flYChipNot'), count: coming ? undefined : n.notStarted },
        { id: 'started', label: tt('flYChipStarted'), count: coming ? undefined : n.started },
        { id: 'part', label: tt('flYChipPart'), count: coming ? undefined : n.part }
      ] });
    }
    if (v.seg === 'away' && typeof App !== 'undefined' && App.slotRows) html += App.slotGroup('yardAway', ctx);
    html += '<div class="fl-list" id="fl-yard-list" data-control="yard-list">' + (loaded ? list() : K1.skeleton(3)) + '</div>';
    if (v.seg === 'yard' && loaded && !v.q) html += mechHtml(cache, ctx);
    if (v.seg === 'done' && loaded && typeof App !== 'undefined' && App.slotGroup) {
      var more = App.slotGroup('yardDone', ctx);      // "Every job card" (jobhistory.js)
      if (more) html += '<div class="sh-gap"></div>' + more;
    }
    html += '</div>';
    if (!opts.renew) el.innerHTML = html;
    else if (!K1.renew(el, html)) return;             // it says what it said, and is wired

    var q = el.querySelector('#fl-yard-q');
    if (q && !q.__wired) {                            // the box that has the cursor stays the box it was (kit.js renew)
      q.__wired = true;
      q.value = v.q;
      /* The list alone is redrawn as someone types, so the field keeps focus (and the keyboard stays up); a sheet draws
         all of it around the box. */
      q.addEventListener('input', function () {
        v.q = q.value;
        if (opts.renew) redraw(); else el.querySelector('#fl-yard-list').innerHTML = list();
      });
    }
    K1.on(el, 'flSeg', function (b) { v.seg = String(b.args); v.filter = null; redraw(); });
    K1.on(el, 'flChip', function (b) { v.filter = v.filter === String(b.args) ? null : String(b.args); redraw(); });
    K1.on(el, 'flOpen', function (b) { ctx.open('job', { id: String(b.args) }, b); });
    if (typeof App !== 'undefined' && App.slotRows) K1.on(el, 'slot', App.slotOpen(ctx));
    K1.on(el, 'flMech', function (b) { ctx.open('yardMech', { id: String(b.args) }, b); });
  }

  function render(el, ctx) {
    var K1 = K(), cache = cacheNow(), now = ctx.now(), u = ctx.user || {};
    var n = counts(cache, now, u);
    var sub = arriving(ctx) || (n.buses === 1 ? tt('flYSubOne') : tt('flYSub', [n.buses]));
    var head = K1.header({ title: tt('flYTitle'), sub: sub, avatar: { id: u.id, name: u.name } });
    if (ctx.can('addJob')) head += '<div class="fl-cta">' + K1.button({ label: tt('flYNew'), icon: 'plus', act: 'flNew', control: 'yard-new' }) + '</div>';
    body(el, ctx, { head: head });
    K1.on(el, 'flNew', function (b) { ctx.open('newJob', {}); });
  }

  /* "Open cards of {name}": the cards that mechanic is on, as the Yard's own rows. A card opens as the second sheet. */
  function mechSheet(args, ctx) {
    var K1 = K(), id = String(args && args.id), users = live(ctx.rows('users')), buses = live(ctx.rows('buses'));
    var name = nameOf(users, id);
    var now = ctx.now(), coming = arriving(ctx);
    var list = live(ctx.rows('jobcards')).filter(function (c) { return J().inYard(c) && J().onJob(c, id); }).sort(byAge);
    var body = list.length ? '<div class="fl-cards">' + list.map(function (c) { return cardHtml(rowOf(c, 'yard', now, users, buses), 'yard'); }).join('') + '</div>'
      : coming ? K1.skeleton(2) : '<p class="k-foot fl-empty">' + esc(tt('flYMechNone')) + '</p>';
    return {
      name: 'yardMech', title: tt('flYMechTitle', [name || id]), sub: coming || undefined, detent: 'large', body: body,
      onOpen: function (h) { K1.on(h.el, 'flOpen', function (b) { ctx.open('job', { id: String(b.args) }, b); }); }
    };
  }

  if (typeof App !== 'undefined') {
    App.screen('yard', {
      word: 'yard', icon: 'wrench', render: render,
      controls: {
        addJob: { id: 'yard-new', where: 'screen' },
        outsideJob: { id: 'yard-seg-away', where: 'screen' },
        /* the list of open cards is the job list (UX F14): viewJobs is what it is for */
        viewJobs: { id: 'yard-list', where: 'screen' }
      }
    });
    App.defineSheet('yardMech', mechSheet);
  }

  var api = { body: body, rows: rows, counts: counts, mechanics: mechanics, haystack: haystack, view: view, STORES: STORES, CAP: CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
