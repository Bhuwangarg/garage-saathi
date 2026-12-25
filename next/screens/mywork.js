/* Saathi Next -- the mechanic's My work (no tab bar). Plain script, ES5; global NextMyWork and the screen `mywork`.
 * Styles: next/screens/floor.css. Test: test_next_floor.js.
 * Spec: saathi-next-ui.md 7.6.1 (My work, four hero states), 7.6.2 and 7.6.3 (Need a part, Done: both are sheets of
 * jobcard.js), saathi-next-ux.md "Mechanic". Look: docs/v2/plan/juice/floor.html, screen 3.
 *
 * RULES FROM v2, re-implemented (v2/screens/jobs.js and jobcard.js are not loaded):
 *   - a mechanic sees the cards they are on, by id, and no others: NextJob.guard() / onJob() -- the ONE own-cards rule
 *     (jobcard.js guard()). This file has no idea of its own about who is on a job.
 *   - "I have started" and "Done" stamp ONE field each, startAt and completeAt, and never `status`: `done` is a close, a
 *     close needs the owner or a supervisor and the photo gate, and a mechanic's push that set it is refused by the
 *     server (jobcard.js stamp()). A field already set is not written again, so a double tap writes once.
 *   - a card that is away for repair is not in the yard and is not on the mechanic's list (jobs.js matches()).
 *   - "Done today": closed cards (closed or signed off) of the garage's day, plus the cards this mechanic has marked done
 *     that the supervisor has not closed yet ("waiting for sign-off").
 * "Need a part" is drawn to a mechanic by role, as v2 does (jobcard.js: isMech || can('requestPart')), and to any other
 * login only with `requestPart`. The request is kept on the job card (partRequests), and the server takes a mechanic's
 * write to a card they are on (sync_server.py, "A mechanic works on the cards they are on"). */
var NextMyWork = (function (root) {
  'use strict';

  W.register({
    flMEyeIn: { en: '{0} · checked in {1}', hi: '{0} · {1} बजे हाज़िरी लगी' },
    flMEyeOut: { en: '{0} · not checked in', hi: '{0} · हाज़िरी नहीं लगी' },
    flMSearch: { en: 'Search a bus or job card', hi: 'बस या जॉब कार्ड खोजें' },
    flMUpNext: { en: 'Up next', hi: 'अगला काम' },
    flMWorking: { en: 'Working on', hi: 'काम चल रहा है' },
    flMFinished: { en: 'Finished', hi: 'पूरा हुआ' },
    flMHigh: { en: 'High priority', hi: 'ज़रूरी काम' },
    flMStanding: { en: 'Standing {0}', hi: '{0} से खड़ी' },
    flMWith: { en: 'With {0}', hi: '{0} के साथ' },
    flMStart: { en: 'I have started', hi: 'मैंने शुरू कर दिया' },
    flMSaving: { en: 'Saving', hi: 'सेव हो रहा है' },
    flMStartedToast: { en: 'Started at {0}', hi: '{0} बजे शुरू' },
    flMStartedStrip: { en: 'Started at {0}', hi: '{0} बजे शुरू' },
    flMNeedPart: { en: 'Need a part', hi: 'पुर्ज़ा चाहिए' },
    flMAsked: { en: 'Asked the store', hi: 'स्टोर से माँगा' },
    flMDone: { en: 'Done', hi: 'पूरा' },
    flMFinishedAt: { en: 'Done at {0}. The supervisor closes it.', hi: '{0} बजे पूरा। सुपरवाइज़र इसे बंद करेंगे।' },
    flMShowNext: { en: 'Show the next job', hi: 'अगला काम दिखाएं' },
    flMNoneTitle: { en: 'No job for you right now', hi: 'अभी आपके लिए कोई काम नहीं' },
    flMNoneSub: { en: 'The supervisor will put your name on one.', hi: 'सुपरवाइज़र आपका नाम किसी काम पर लगाएंगे।' },
    flMNext: { en: 'Next ({0})', hi: 'अगले ({0})' },
    flMDoneToday: { en: 'Done today ({0})', hi: 'आज पूरे ({0})' },
    flMNothingElse: { en: 'Nothing else for you', hi: 'आपके लिए और कुछ नहीं' },
    flMNothingDone: { en: 'Nothing finished today yet.', hi: 'आज अभी कुछ पूरा नहीं हुआ।' },
    flMSeeAll: { en: 'See all {0}', hi: 'सभी {0} देखें' },
    flMDoneAt: { en: 'Done at {0}', hi: '{0} बजे पूरा' },
    flMNoFault: { en: 'No fault written', hi: 'खराबी लिखी नहीं' },
    flMNoMatch: { en: 'Nothing matches that.', hi: 'इससे कुछ नहीं मिला।' },
    flMNotStarted: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' }
  });

  var CAP = 10;                       // ui.md 7.6.1: Next is capped at 10, then "See all {n}"
  var STORES = ['jobcards', 'buses', 'users', 'attendance'];

  function J() { return root.NextJob; }
  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function tt(id, a) { return W.t(id, a); }
  function ic(n, s) { return root.Icon(n, s); }
  function live(l) { return (l || []).filter(function (x) { return x && !x._deleted; }); }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. A mechanic
     with no job yet, and one who has not checked in, may only be one whose cards have not come. */
  function arriving(ctx) { return ctx.arriving ? ctx.arriving() : ''; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* What the screen is for this person: the hero's kind and card, the Next list, Done today. `opts.finished` is the id
     of the card they marked done a moment ago: the hero stays on it ("Finished") until they ask for the next job. */
  function state(cache, userId, opts) {
    var j = J(), o = opts || {}, c = cache || {};
    var me = { id: userId, role: 'mechanic' };
    var now = typeof o.now === 'number' ? o.now : Date.now();
    var today = j.istDay(now);
    var mine = live(c.jobcards).filter(function (x) { return j.guard(x, me) && j.onJob(x, userId); });
    var open = mine.filter(function (x) { return !j.closed(x) && !j.away(x); });
    var waiting = open.filter(function (x) { return num(x.completeAt) !== null; });
    var active = open.filter(function (x) { return num(x.completeAt) === null; });
    var working = active.filter(function (x) { return j.stage(x).key === 'working'; })
      .sort(function (a, b) { return (j.stage(b).at || 0) - (j.stage(a).at || 0); });
    function queue(list) {
      return list.slice().sort(function (a, b) {
        var ah = a.priority === 'high' ? 0 : 1, bh = b.priority === 'high' ? 0 : 1;
        if (ah !== bh) return ah - bh;
        var x = j.cardAt(a), y = j.cardAt(b);
        if (x === null && y === null) return String(a.id).localeCompare(String(b.id));
        if (x === null) return 1;
        if (y === null) return -1;
        return x - y || String(a.id).localeCompare(String(b.id));
      });
    }
    var upnext = queue(active.filter(function (x) { return j.stage(x).key === 'notStarted'; }));

    var kind = 'none', hero = null, just = null;
    if (o.finished) just = waiting.filter(function (x) { return String(x.id) === String(o.finished); })[0] || null;
    if (just) { kind = 'finished'; hero = just; }
    else if (working.length) { kind = 'working'; hero = working[0]; }
    else if (upnext.length) { kind = 'upnext'; hero = upnext[0]; }
    else if (waiting.length) {
      kind = 'finished';
      hero = waiting.slice().sort(function (a, b) { return b.completeAt - a.completeAt; })[0];
    }
    var rest = queue(active.filter(function (x) { return !hero || x.id !== hero.id; }));
    var done = mine.filter(function (x) {
      if (j.closed(x)) { var at = j.stage(x).at; return at !== null && j.istDay(at) === today; }
      return num(x.completeAt) !== null && j.istDay(x.completeAt) === today && !j.away(x);
    }).map(function (x) {
      var cl = j.closed(x);
      return { card: x, at: cl ? j.stage(x).at : x.completeAt, signed: x.status === 'verified' };
    }).sort(function (a, b) { return b.at - a.at; });
    return {
      kind: kind, hero: hero, next: rest, done: done,
      /* a mechanic who has a card waiting for the supervisor and one still to do: the Finished hero offers the next */
      hasNext: active.length > 0
    };
  }

  /* ===== Drawing =========================================================================================== */

  var view = { finished: null, all: false, q: '' };
  var busy = {};

  function regOf(buses, id) {
    for (var i = 0; i < (buses || []).length; i++) if (buses[i] && String(buses[i].id) === String(id)) return buses[i].regNo || buses[i].id;
    return String(id == null ? '' : id);
  }
  function nameOf(users, id) {
    for (var i = 0; i < (users || []).length; i++) if (users[i] && String(users[i].id) === String(id)) return users[i].name || users[i].id;
    return '';
  }

  /* Sent back and not closed since: the badge, and under the fault who says what is not right. */
  function backBadge(c) { return J().sentBack(c) ? K().badge(tt('rwBadge'), 'orange') : ''; }
  function backWhy(c, users) {
    var last = J().sentBack(c) && J().lastRework(c);
    if (!last) return '';
    var by = nameOf(users, last.by);
    return (by ? by + ': ' : '') + (last.reason || '');
  }

  function heroBody(c, kind, ctx, users, buses, now) {
    var j = J(), reg = regOf(buses, c.busId);
    var others = j.crew(c).filter(function (m) { return String(m.userId) !== String(ctx.user.id); }).map(function (m) { return nameOf(users, m.userId) || m.userId; });
    var age = j.cardAt(c);
    var meta = [];
    if (age !== null) meta.push(tt('flMStanding', [j.ageText(Math.max(now - age, 0))]));
    if (others.length) meta.push(tt('flMWith', [others.join(', ')]));
    var tag = kind === 'working' ? 'flMWorking' : kind === 'finished' ? 'flMFinished' : 'flMUpNext';
    var h = '<div class="fl-hero-head"><span class="fl-hero-tag fl-hero-tag-' + kind + '">' + esc(tt(tag)) + '</span>' +
      (kind === 'upnext' && c.priority === 'high' ? K().badge(tt('flMHigh'), 'red') : '') + backBadge(c) + '</div>' +
      '<button type="button" class="fl-hero-open" data-act="flHeroOpen" data-args="' + esc(c.id) + '">' +
      '<span class="fl-hero-bus">' + esc(reg) + '</span>' +
      '<span class="fl-hero-fault">' + esc(c.problem || tt('flMNoFault')) + '</span>' +
      (backWhy(c, users) ? '<span class="fl-hero-meta"><span>' + esc(backWhy(c, users)) + '</span></span>' : '') +
      (meta.length ? '<span class="fl-hero-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</span>' : '') + '</button>';
    if (kind === 'upnext') {
      h += '<button type="button" class="k-btn k-btn-primary fl-hero-go" data-act="flStart" data-args="' + esc(c.id) + '"><span>' + esc(busy[c.id] ? tt('flMSaving') : tt('flMStart')) + '</span></button>';
    } else if (kind === 'working') {
      h += '<div class="fl-strip"><i class="fl-strip-dot"></i><span>' + esc(tt('flMStartedStrip', [j.clock(c.startAt || j.stage(c).at)])) + '</span></div>' +
        '<div class="fl-hero-btns">';
      /* A mechanic asks for parts by role, as v2 does (jobcard.js: isMech || can('requestPart')); he does not hold the
         capability, so gating on can() alone hid the button from the one role the sheet exists for. */
      if (ctx.role === 'mechanic' || ctx.can('requestPart')) {
        var asked = j.hasRequested(c);
        h += '<button type="button" class="k-btn k-btn-secondary fl-hero-b' + (asked ? ' fl-btn-asked' : '') + '" data-act="flPart" data-args="' + esc(c.id) + '" data-control="mywork-part"><span>' + esc(tt(asked ? 'flMAsked' : 'flMNeedPart')) + '</span></button>';
      }
      h += '<button type="button" class="k-btn fl-hero-b fl-btn-green" data-act="flDone" data-args="' + esc(c.id) + '"><span>' + esc(tt('flMDone')) + '</span></button></div>';
    } else {
      h += '<div class="fl-finished">' + ic('check-circle', 28) + '<span>' + esc(tt('flMFinishedAt', [j.clock(c.completeAt)])) + '</span></div>';
      if (view.hasNext) h += '<button type="button" class="k-btn k-btn-secondary fl-hero-go" data-act="flShowNext"><span>' + esc(tt('flMShowNext')) + '</span></button>';
    }
    return h;
  }

  function heroHtml(st, ctx, users, buses, now, coming) {
    var K1 = K();
    if (st.kind === 'none' && coming) return K1.skeleton(3);
    if (st.kind === 'none') return '<div class="fl-none">' + K1.empty({ icon: 'check-circle', title: tt('flMNoneTitle'), sub: tt('flMNoneSub') }) + '</div>';
    view.hasNext = st.hasNext;
    return K1.hero({ kind: 'action', body: heroBody(st.hero, st.kind, ctx, users, buses, now) });
  }

  function rowHtml(c, users, buses, now, trailing, dim) {
    var j = J(), age = j.cardAt(c);
    var right = trailing !== undefined ? trailing : (age === null ? '' : j.ageText(Math.max(now - age, 0)));
    return '<button type="button" class="fl-mrow k-press' + (dim ? ' fl-mrow-done' : '') + '" data-act="flOpen" data-args="' + esc(c.id) + '">' +
      '<span class="fl-mrow-t"><span class="fl-mrow-bus">' + esc(regOf(buses, c.busId)) + '</span>' +
      '<span class="fl-mrow-fault">' + esc(c.problem || tt('flMNoFault')) + '</span>' +
      /* the badge and the words under the bus, on as many lines as they take: beside the age they cut each other off */
      (backWhy(c, users) ? '<span class="fl-mrow-fault sh-wrap">' + esc(backWhy(c, users)) + '</span>' : '') +
      (backBadge(c) ? '<span class="fl-badges">' + backBadge(c) + '</span>' : '') + '</span>' +
      (right ? '<span class="fl-mrow-r">' + right + '</span>' : '') + '<span class="k-chev">' + ic('chevron', 14) + '</span></button>';
  }

  function nextHtml(st, users, buses, now, coming) {
    var K1 = K(), list = st.next, shown = view.all ? list : list.slice(0, CAP);
    var body;
    if (!list.length && coming) return '';
    if (!list.length) body = K1.group({ rows: [K1.row({ icon: { name: 'check-circle', tone: 'green' }, title: tt('flMNothingElse') })] });
    else {
      body = '<div class="fl-mlist">' + shown.map(function (c) { return rowHtml(c, users, buses, now); }).join('') + '</div>' +
        (list.length > shown.length ? '<button type="button" class="k-link fl-seeall" data-act="flSeeAll">' + esc(coming ? tt('seeAll') : tt('flMSeeAll', [list.length])) + '</button>' : '');
    }
    return '<section class="fl-msec"><p class="fl-section">' + esc(tt('flMNext', [coming ? '…' : list.length])) + '</p>' + body + '</section>';
  }

  function doneHtml(st, users, buses, now, coming) {
    var K1 = K(), j = J();
    if (!st.done.length && coming) return '';
    var body = st.done.length ? '<div class="fl-mlist">' + st.done.map(function (d) {
      var badge = d.signed ? K1.badge(tt('flJSigned'), 'green') : K1.badge(tt('flJWaiting'), 'blue');
      var c = d.card;
      return '<div class="fl-mrow fl-mrow-done fl-mrow-static"><span class="fl-mrow-t"><span class="fl-mrow-bus">' + esc(regOf(buses, c.busId)) + '</span>' +
        '<span class="fl-mrow-fault">' + esc(c.problem || tt('flMNoFault')) + '</span>' +
        '<span class="fl-mrow-fault">' + esc(tt('flMDoneAt', [j.clock(d.at)])) + '</span></span>' + badge + '</div>';
    }).join('') + '</div>' : '<p class="k-foot fl-empty fl-left">' + esc(tt('flMNothingDone')) + '</p>';
    return '<section class="fl-msec"><p class="fl-section">' + esc(tt('flMDoneToday', [coming ? '…' : st.done.length])) + '</p>' + body + '</section>';
  }

  var asked = {}, askedOf = null;              // of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow)
  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensureLoaded(ctx) {
    var key = ctx.user ? ctx.user.id : '';
    if (askedOf !== copyNow()) asked = {};
    if (asked[key]) return;
    var here = asked, load = ctx.load(STORES);
    here[key] = true;
    askedOf = copyNow();                       // after the asking: that begins a new copy itself when another person's was open
    load.then(function () { ctx.redraw(); }, function () { here[key] = false; });
  }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }

  function searchHtml(q, st, users, buses, now, coming) {
    var j = J(), n = String(q).toLowerCase().replace(/\s+/g, '');
    var pool = st.next.concat(st.hero ? [st.hero] : []).concat(st.done.map(function (d) { return d.card; }));
    var hits = pool.filter(function (c) { return (regOf(buses, c.busId) + ' ' + (c.problem || '')).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0; });
    /* A mechanic with viewStore also finds parts (S5, stock.js): loaded on the first query, not when My work opens. The
       cards' heading shows only when both groups have something to say. */
    var parts = root.NextStock && typeof App !== 'undefined' && App.context ? root.NextStock.partsGroup(App.context(), q) : '';
    if (!hits.length && !parts) return coming ? K().skeleton(2) : '<p class="k-foot fl-empty">' + esc(tt('flMNoMatch')) + '</p>';
    var cards = hits.length ? '<div class="fl-mlist">' + hits.map(function (c) { return rowHtml(c, users, buses, now, j.stage(c).closed ? '' : undefined); }).join('') + '</div>' : '';
    if (parts && hits.length) cards = '<div class="k-section"><h2 class="k-section-t">' + esc(tt('skYourCards')) + '</h2></div>' + cards;
    return cards + parts;
  }

  function render(el, ctx) {
    var K1 = K(), j = J(), cache = cacheNow(), now = ctx.now(), u = ctx.user || {};
    ensureLoaded(ctx);
    var loaded = STORES.every(function (n) { return Array.isArray(cache[n]); });
    var P = root.Profile, at = null;
    if (P && typeof P.state === 'function') { var ps = P.state(cache.attendance || [], u.id, now); at = ps.checkedIn ? ps.at : null; }
    var coming = arriving(ctx);
    var sub = at !== null ? tt('flMEyeIn', [u.name || '', j.clock(at)]) : coming ? (u.name ? u.name + ' · ' : '') + coming : tt('flMEyeOut', [u.name || '']);
    var html = '<div class="fl fl-mywork" data-control="mywork-list">' + K1.header({ title: tt('myWork'), sub: sub, avatar: { id: u.id, name: u.name } }) +
      K1.search({ id: 'fl-mw-q', placeholder: tt('flMSearch') });
    function mainHtml() {
      var st2 = state(cacheNow(), u.id, { now: ctx.now(), finished: view.finished }), n2 = ctx.now();
      var us = live(cacheNow().users), bs = live(cacheNow().buses), wait = arriving(ctx);
      return view.q ? searchHtml(view.q, st2, us, bs, n2, wait)
        : '<div class="fl-herow">' + heroHtml(st2, ctx, us, bs, n2, wait) + '</div>' + nextHtml(st2, us, bs, n2, wait) + doneHtml(st2, us, bs, n2, wait);
    }
    if (!loaded) html += K1.skeleton(3);
    else html += '<div id="fl-mw-main">' + mainHtml() + '</div>';
    /* myworkFoot: its own group at the foot, not while searching (the results are the whole screen then) */
    var foot = typeof App !== 'undefined' && App.slotRows ? App.slotGroup('myworkFoot', ctx) : '';
    if (loaded && foot) html += '<div id="fl-mw-foot">' + foot + '</div>';
    html += '</div>';
    el.innerHTML = html;

    var q = el.querySelector('#fl-mw-q');
    q.value = view.q;
    /* only the body under the field is redrawn as someone types, so the field keeps its focus */
    q.addEventListener('input', function () {
      view.q = q.value;
      var m = el.querySelector('#fl-mw-main'), f = el.querySelector('#fl-mw-foot');
      if (m) m.innerHTML = mainHtml();
      if (f) f.hidden = !!view.q;
    });
    var fo = el.querySelector('#fl-mw-foot');
    if (fo) fo.hidden = !!view.q;
    if (typeof App !== 'undefined' && App.slotRows) K1.on(el, 'slot', App.slotOpen(ctx));

    K1.on(el, 'flHeroOpen', function (b) { ctx.open('job', { id: String(b.args) }, b); });
    K1.on(el, 'flOpen', function (b) { ctx.open('job', { id: String(b.args) }, b); });
    K1.on(el, 'flSeeAll', function () { view.all = true; ctx.redraw(); });
    K1.on(el, 'flShowNext', function () { view.finished = null; ctx.redraw(); });
    K1.on(el, 'flPart', function (b) { ctx.open('needPart', { id: String(b.args) }, b); });
    K1.on(el, 'flDone', function (b) { ctx.open('done', { id: String(b.args), onDone: function () { view.finished = String(b.args); ctx.redraw(); } }, b); });
    K1.on(el, 'flStart', function (b) {
      var id = String(b.args);
      if (busy[id]) return;
      busy[id] = true;
      var when = Date.now();
      /* The word changes after 400 ms (ui.md 7.6.1), never before: a quick save should not flash "Saving". */
      var slow = setTimeout(function () { var s = b.querySelector('span'); if (s) s.textContent = tt('flMSaving'); }, 400);
      /* jobcard.js stamp(): startAt only, and only if it is not set; `status` is the supervisor's. */
      j.edit(ctx, id, function (card) {
        if (j.closed(card) || card.startAt != null || !j.onJob(card, ctx.user.id)) return false;
        card.startAt = when;
      }).then(function (r) {
        clearTimeout(slow); busy[id] = false;
        if (!r) { K1.toast(tt('flMNotStarted')); ctx.redraw(); return; }
        K1.toast(tt('flMStartedToast', [j.clock(when)]));
      });
    });
  }

  if (typeof App !== 'undefined') {
    App.screen('mywork', {
      word: 'myWork', icon: 'wrench', render: render,
      controls: {
        requestPart: { id: 'mywork-part', where: 'screen' },
        /* My work is the mechanic's job list (UX F14) */
        viewJobs: { id: 'mywork-list', where: 'screen' }
      }
    });
  }

  var api = { state: state, view: view, STORES: STORES, CAP: CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
