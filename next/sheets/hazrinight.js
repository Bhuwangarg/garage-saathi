/* Saathi Next -- the crew hazri's night ("who worked that night?"), its two choosing sheets (who was on a bus, which
 * buses ran) and Tonight's Hazri row. Plain script, ES5; global NextHazriNight. Words: prefix hz (the ones only these
 * sheets say; the shared ones are hazriui.js's). Styles: hazri.css. Spec: docs/v2/plan/crew-hazri-ui.md sections 4.1, 5
 * and 7. Tests: test_next_hazri_night.js (node), test_next_hazri_night_browser.js (Chrome).
 *
 * It reads no hazri record and decides no mark: NextHazri hands it the night, NextHazriUi draws an item. */
var NextHazriNight = (function (root) {
  'use strict';

  var WORDS = {
    hzNightBefore: { en: 'Night before', hi: 'पिछली रात' },
    hzNightAfter: { en: 'Night after', hi: 'अगली रात' },
    hzIsTonight: { en: 'This is tonight.', hi: 'यह आज की रात है।' },
    hzEnds: { en: 'Ends at {t} on {0}', hi: '{0} को सुबह {t} बजे खत्म होगी' },
    hzEnded: { en: 'Ended at {t} on {0}. A change now needs a reason.', hi: '{0} को सुबह {t} बजे खत्म हुई। अब बदलाव के लिए वजह लिखनी होगी।' },
    hzClosedOwner: { en: '{0} is closed. A change needs a reason.', hi: '{0} बंद है। बदलाव के लिए वजह लिखनी होगी।' },
    hzToSettleN: { en: 'To settle · {0}', hi: 'तय करना है · {0}' },
    hzSoFar: { en: 'Tonight so far', hi: 'आज रात अब तक' },
    hzNothing: { en: 'Nothing to settle', hi: 'तय करने को कुछ नहीं' },
    hzCounts: { en: '{0} on duty · {1} leave · {2} absent · {3} off', hi: 'ड्यूटी पर {0} · अवकाश {1} · ग़ैरहाज़िर {2} · खाली {3}' },
    hzNoGate: { en: '{0} buses on the list had no gate check', hi: 'सूची की {0} बसों का गेट चेक नहीं हुआ' },
    hzNoGateOne: { en: '1 bus on the list had no gate check', hi: 'सूची की 1 बस का गेट चेक नहीं हुआ' },
    hzEmptySeat: { en: '{0} ran with an empty seat', hi: '{0} बसें खाली सीट के साथ चलीं' },
    hzEmptySeatOne: { en: '1 ran with an empty seat', hi: '1 बस खाली सीट के साथ चली' },
    hzGroupN: { en: '{0} · {1}', hi: '{0} · {1}' },
    hzSubGate: { en: '{0} · {1} · board at the gate check, {2}', hi: '{0} · {1} · गेट चेक पर बोर्ड, {2}' },
    hzSubEnd: { en: '{0} · {1} · board at {t}', hi: '{0} · {1} · सुबह {t} का बोर्ड' },
    hzSubNow: { en: '{0} · {1} · board now', hi: '{0} · {1} · अभी का बोर्ड' },
    hzSubMarkedBus: { en: '{0} · {1} · marked by {2}, {3}', hi: '{0} · {1} · {2} ने {3} बजे लगाई' },
    hzSubBy: { en: 'Marked by {0}, {1}', hi: '{0} ने {1} बजे लगाई' },
    hzSubUntil: { en: 'Marked by {0}, {1} · until {2}', hi: '{0} ने {1} बजे लगाई · {2} तक' },
    hzUnsetSub: { en: 'Everyone counts as Off until it is set.', hi: 'तय होने तक सबको खाली गिना जाएगा।' },
    hzMonthOf: { en: 'Hazri for {0}', hi: '{0} की हाज़िरी' },
    hzNobodyT: { en: 'Nobody is on the hazri', hi: 'हाज़िरी में कोई नहीं है' },
    hzNobodyS: { en: 'Add drivers and conductors in the crew bank.', hi: 'क्रू बैंक में ड्राइवर और कंडक्टर जोड़ें।' },
    hzBusTitle: { en: 'Who was on {0}?', hi: '{0} पर कौन था?' },
    hzNobody: { en: 'Nobody', hi: 'कोई नहीं' },
    hzBusSave: { en: 'Save: {0} on duty', hi: 'सहेजें: {0} ड्यूटी पर' },
    hzBusSaveOne: { en: 'Save: 1 on duty', hi: 'सहेजें: 1 ड्यूटी पर' },
    hzChooseOne: { en: 'Choose at least one person.', hi: 'कम से कम एक व्यक्ति चुनें।' },
    hzBusSaved: { en: '{0}: {1} on duty', hi: '{0}: {1} ड्यूटी पर' },
    hzRanSave: { en: 'Save: {0} buses ran', hi: 'सहेजें: {0} बसें चलीं' },
    hzRanSaveOne: { en: 'Save: 1 bus ran', hi: 'सहेजें: 1 बस चली' },
    hzRanSaveNone: { en: 'Save: no bus ran', hi: 'सहेजें: कोई बस नहीं चली' },
    /* the sheets' names for "Who opened what" (next/sheets/adoption.js) */
    adPl_hazriNight: { en: 'Hazri: a night', hi: 'हाज़िरी: एक रात' },
    adPl_hazriBus: { en: 'Hazri: who was on a bus', hi: 'हाज़िरी: बस पर कौन था' },
    adPl_hazriRan: { en: 'Hazri: which buses ran', hi: 'हाज़िरी: कौन-सी बसें चलीं' }
  };
  if (typeof W !== 'undefined') W.register(WORDS);

  var GROUPS = ['duty', 'leave', 'absent', 'off'];
  var SEATS = ['d1', 'd2', 'con'];
  var SEAT_WORD = { d1: 'flTSeatD1', d2: 'flTSeatD2', con: 'flTSeatCon' };
  var PAGE_OF = 200, GONE_MS = 150, IST = 19800000;

  function K() { return root.Kit; }
  function H() { return root.NextHazri; }
  function U() { return root.NextHazriUi; }
  function ic(name, size) { return root.Icon(name, size); }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function fold(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
  function wrap(s) { return { html: '<span class="hz-l sh-wrap">' + esc(s) + '</span>' }; }
  function toList(n) { return Array.prototype.slice.call(n); }

  /* The store rows themselves, not ctx.rows: night() tells a store not read yet from an empty one. */
  function cacheNow(ctx) {
    var c = root.S && root.S.cache;
    if (c) return c;
    var o = {};
    H().STORES.forEach(function (s) { o[s] = ctx.rows(s); });
    return o;
  }
  function loaded(c) { return H().STORES.every(function (s) { return Array.isArray(c[s]); }); }
  function addDays(date, n) { return new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function endClock() { var h = H().END_HOUR; return (h < 10 ? '0' : '') + h + ':00'; }
  function busReg(ctx, id) {
    var b = ctx.rows('buses').filter(function (x) { return String(x.id) === String(id); })[0];
    return (b && b.regNo) || String(id);
  }
  /* a sheet on a sheet is the most there is: the next one stands in the top one's place */
  function third() { return !!(K().sheet && K().sheet.depth && K().sheet.depth() >= 2); }

  /* ===== Tonight's row ====================================================================================== */

  var memo = null;
  /* sub, right and args are asked one after another while Tonight draws: the nights are walked once for the three */
  function openNow(ctx) {
    if (memo && memo.ctx === ctx) return memo.v;
    var c = cacheNow(ctx), now = ctx.now(), o = H().open(c, now);
    memo = { ctx: ctx, v: { total: o.total, nights: o.nights, tonight: H().nightOf(now), ready: loaded(c) } };
    Promise.resolve().then(function () { memo = null; });
    return memo.v;
  }
  var ENTRY = {
    cap: 'hazri', sheet: 'hazriNight', icon: 'people', order: 10, control: 'hazri-night',
    title: function () { return tt('hzTitle'); },
    sub: function (ctx) {
      var o = openNow(ctx);
      if (!o.ready) return '';
      var earlier = o.nights.filter(function (n) { return n.date < o.tonight; })[0];
      if (earlier) return tt('hzNightOf', [H().nightName(earlier.date)]);
      if (o.total) return tt('hzSoFar');
      /* "nothing" is not said of rows that have not all come */
      return ctx.arriving && ctx.arriving() ? '' : tt('hzNothing');
    },
    right: function (ctx) {
      var n = openNow(ctx).total;
      return n ? { text: n === 1 ? tt('hzOneToSettle') : tt('hzNToSettle', [n]), tone: 'amber' } : '';
    },
    args: function (ctx) {
      var o = openNow(ctx);
      return { date: o.nights.length ? o.nights[0].date : o.tonight };
    }
  };

  /* ===== The night ========================================================================================== */

  function seatWord(p) {
    return p.seat ? tt(SEAT_WORD[p.seat]) : tt(p.role === 'conductor' ? 'hzExtraConductor' : 'hzExtraDriver');
  }
  function subLine(p) {
    var r = p.rests || {}, clock = U().clock;
    if (p.mark === 'duty') {
      if (r.by === 'gate') return tt('hzSubGate', [p.reg, seatWord(p), clock(r.at)]);
      if (r.by === 'end') return tt('hzSubEnd', { 0: p.reg, 1: seatWord(p), t: endClock() });
      if (r.by === 'mark') return tt('hzSubMarkedBus', [p.reg, seatWord(p), r.who, clock(r.at)]);
      return tt('hzSubNow', [p.reg, seatWord(p)]);
    }
    if (p.mark === 'off' || r.by !== 'mark') return '';
    if (p.mark === 'leave' && p.until) return tt('hzSubUntil', [r.who, clock(r.at), U().dayShort(p.until)]);
    return tt('hzSubBy', [r.who, clock(r.at)]);
  }
  function personRow(p) {
    var F = root.NextFleet, sub = subLine(p);
    var o = { act: 'hzPerson', args: p.crewId, avatar: { id: p.crewId, name: p.name, src: F && F.faceOf ? F.faceOf(p.rec) : '' }, title: wrap(p.name), chevron: true };
    if (sub) o.sub = wrap(sub);
    if (p.item) o.badge = K().badge(tt('hzToSettle'), 'orange');
    if (p.unsent) o.right = { text: tt('shNotSent'), tone: 'amber' };
    return K().row(o);
  }

  function groupsHtml(n, st) {
    var q = fold(st.q), out = '';
    GROUPS.forEach(function (mark) {
      if (st.chip !== 'all' && st.chip !== mark) return;
      var people = n.people.filter(function (p) { return p.mark === mark && (!q || fold(p.name).indexOf(q) >= 0); });
      if (!people.length) return;
      var shown = st.shown[mark] || PAGE_OF;
      out += K().group({ head: tt('hzGroupN', [U().markWord(mark), people.length]), rows: people.slice(0, shown).map(personRow) });
      if (people.length > shown) {
        out += K().button({ kind: 'secondary', label: tt('shMore', [Math.min(PAGE_OF, people.length - shown)]), act: 'hzMore', args: mark });
      }
    });
    if (!out && q) out = K().group({ rows: [K().row({ title: { html: '<span class="k-muted sh-wrap">' + esc(tt('shNothing', [st.q])) + '</span>' } })] });
    return out;
  }
  function chipsHtml(n, st) {
    var c = n.counts;
    return K().chips({ id: 'hzMk', on: st.chip, items: [{ id: 'all', label: tt('hzAll'), count: c.all }].concat(GROUPS.map(function (m) {
      return { id: m, label: U().markWord(m), count: c[m] };
    })) });
  }
  function midHtml(n, ctx) {
    var out = '';
    if (!n.ended && n.list === 'unset' && ctx.can('assignDriver')) {
      out += K().group({ rows: [K().row({ act: 'hzList', icon: { name: 'warning', tone: 'amber' }, title: wrap(tt('flTUnsetTitle')), sub: wrap(tt('hzUnsetSub')), chevron: true })] });
    } else if (!n.ended && n.list === 'none') {
      out += K().group({ rows: [K().row({ title: wrap(tt('flTNoneTitle')) })] });
    }
    var c = n.counts, b = n.buses, buses = [];
    out += '<p class="hz-counts">' + esc(tt('hzCounts', [c.duty, c.leave, c.absent, c.off])) + '</p>';
    if (b.noGate > 0) buses.push(b.noGate === 1 ? tt('hzNoGateOne') : tt('hzNoGate', [b.noGate]));
    if (b.emptySeat > 0) buses.push(b.emptySeat === 1 ? tt('hzEmptySeatOne') : tt('hzEmptySeat', [b.emptySeat]));
    if (buses.length) out += '<p class="hz-counts">' + esc(buses.join(' · ')) + '</p>';
    return out;
  }
  function footHtml(n) {
    var ym = H().monthOf(n.date);
    return K().group({ rows: [K().row({ act: 'hzMonth', icon: { name: 'calendar', tone: 'grey' }, title: wrap(tt('hzMonthOf', [U().monthName(ym)])), chevron: true })] });
  }

  function nightSpec(args, ctx) {
    if (!ctx.can('hazri')) {
      return { name: 'hazriNight', title: tt('hzTitle'), detent: 'large', page: !!args.page, body: '<div data-control="hazri-night">' + U().state('noOpen') + '</div>' };
    }
    /* kept in the args too: the desk, and a way back, make this sheet again from them */
    var st = { date: args.date || H().nightOf(ctx.now()), q: '', chip: 'all', shown: {}, pending: {}, leaving: 0, fetched: {}, error: false, loading: false };
    args.date = st.date;
    var h = null;

    function again() { if (h) paint(); }
    function model() { return H().night(cacheNow(ctx), st.date, ctx.now()); }

    /* what the body shows: one of the states of UI 5.5, or the night */
    function view(n) {
      if (st.error) return 'error';
      if (n.state === 'loading') return 'loading';
      if (n.state === 'before') return 'before';
      if (n.state === 'notHere') return offline() || st.fetched[H().monthOf(n.date)] === 'failed' ? 'notHere' : 'fetching';
      if (!n.people.length && !n.items.length) return ctx.arriving && ctx.arriving(again) ? 'loading' : 'empty';
      return 'ok';
    }
    function barHtml(n) {
      /* the arrow stops where the night before was never recorded; an older one that only is not on the phone is asked for */
      var first = n.date <= n.first && H().night(cacheNow(ctx), addDays(n.date, -1), ctx.now()).state === 'before';
      return U().bar({
        title: tt('hzNightOf', [n.name]),
        before: { act: 'hzNight', args: '-1', label: tt('hzNightBefore'), why: first ? tt('hzFirstNight', [U().dayShort(n.first)]) : null },
        after: { act: 'hzNight', args: '1', label: tt('hzNightAfter'), why: n.date >= H().nightOf(ctx.now()) ? tt('hzIsTonight') : null }
      });
    }
    function stateLine(n) {
      if (n.closed) {
        return U().stateLine({ icon: 'lock', text: tt(ctx.can('hazriClose') ? 'hzClosedOwner' : 'hzClosedOther', [U().monthName(H().monthOf(n.date))]) });
      }
      var day = U().dayShort(new Date(n.endsAt + IST).toISOString().slice(0, 10));
      return U().stateLine({ text: tt(n.ended ? 'hzEnded' : 'hzEnds', { 0: day, t: endClock() }) });
    }
    function headHtml(n) { return barHtml(n) + stateLine(n) + U().note(ctx, again); }
    function cardList(n) {
      var wait = !!(n.wait || (ctx.arriving && ctx.arriving(again)));
      var closed = n.closed && !ctx.can('hazriClose') ? H().monthOf(n.date) : null;
      return n.items.map(function (it) { return { id: it.id, html: U().itemCard(it, { wait: wait, closed: closed, running: !n.ended, own: H().ownLate(ctx, it, 1) }) }; });
    }
    function settleHead(count) { return '<div class="k-section"><h2 class="k-section-t">' + esc(tt('hzToSettleN', [count])) + '</h2></div>'; }

    function body(n, v) {
      var inner;
      if (v === 'error') inner = barHtml(n) + U().state('loadError', { act: 'hzRetry', what: tt('hzThisNight') });
      else if (v === 'loading' || v === 'fetching') inner = barHtml(n) + stateLine(n) + K().skeleton(4);
      else if (v === 'before') inner = barHtml(n) + U().state('before', { first: n.first });
      else if (v === 'notHere') inner = barHtml(n) + U().state('notHere', { what: tt('hzNightOf', [n.name]) });
      else if (v === 'empty') inner = headHtml(n) + K().empty({ icon: 'people', title: tt('hzNobodyT'), sub: tt('hzNobodyS') });
      else {
        var cards = cardList(n);
        inner = '<div id="hz-n-head">' + headHtml(n) + '</div>' +
          '<div id="hz-n-settle">' + (cards.length ? settleHead(cards.length) + cards.map(function (c) { return c.html; }).join('') : '') + '</div>' +
          '<div id="hz-n-mid">' + midHtml(n, ctx) + '</div>' +
          '<div class="sh-gap"></div>' + K().search({ id: 'hz-nq', placeholder: tt('hzSearch') }) +
          '<div id="hz-n-chips">' + chipsHtml(n, st) + '</div>' +
          '<div id="hz-n-groups">' + groupsHtml(n, st) + '</div>' +
          '<div id="hz-n-foot">' + footHtml(n) + '</div>';
      }
      return '<div data-control="hazri-night" data-view="' + v + ':' + n.date + '">' + inner + '</div>';
    }

    function find(sel) { return h.el.querySelector(sel); }
    /* the same control of a new drawing gets the cursor the old one had */
    function swap(box, html) {
      if (!box || box.__html === html) return;
      var a = root.document.activeElement, act = a && box.contains(a) ? a.getAttribute('data-act') : null;
      var arg = act ? a.getAttribute('data-args') : null;
      box.innerHTML = html;
      box.__html = html;
      if (!act) return;
      var twin = toList(box.querySelectorAll('[data-act="' + act + '"]')).filter(function (e) { return e.getAttribute('data-args') === arg; })[0];
      if (twin) twin.focus({ preventScroll: true });
    }

    /* The cards are matched one by one and never drawn as a block: a card that is fading, or whose answer is being
       written, stays the node it is. One that is no longer an item (answered in a sheet above, or by somebody else)
       fades, and its place in the counts goes with it. */
    function settleCards(n) {
      var box = find('#hz-n-settle'), cards = cardList(n), have = {}, want = {};
      cards.forEach(function (c) { want[c.id] = c; });
      toList(box.querySelectorAll('.hz-item')).forEach(function (el) {
        var id = el.getAttribute('data-item');
        have[id] = el;
        if (!want[id] && !st.pending[id]) leave(el);
      });
      if (cards.length && !box.querySelector('.k-section')) box.insertAdjacentHTML('afterbegin', settleHead(cards.length));
      var at = box.querySelector('.k-section');
      cards.forEach(function (c) {
        var el = have[c.id];
        if (el && !st.pending[c.id] && !el.__leaving && el.__html !== undefined && el.__html !== c.html) {
          var had = el.contains(root.document.activeElement);
          el.insertAdjacentHTML('afterend', c.html);
          var fresh = el.nextElementSibling;
          box.removeChild(el);
          el = fresh;
          if (had) el.querySelector('.hz-a').focus({ preventScroll: true });
        } else if (!el) {
          at.insertAdjacentHTML('afterend', c.html);
          el = at.nextElementSibling;
        }
        el.__html = c.html;
        at = el;
      });
    }

    function paint() {
      if (!h.el.querySelector('.k-sheet-body')) return;
      var n = model(), v = view(n), wrapper = find('[data-control="hazri-night"]');
      if (!wrapper || wrapper.getAttribute('data-view') !== v + ':' + n.date || v !== 'ok') {
        var html = body(n, v);
        if (h.el.__night !== html) { h.update(html); h.el.__night = html; wire(n, v); }
        return;
      }
      settleCards(n);
      if (st.leaving) return;                       // the counts change when the card goes, not before
      var box = find('#hz-n-settle'), title = box.querySelector('.k-section-t');
      if (!n.items.length && !box.querySelector('.hz-item')) box.innerHTML = '';
      else if (title) title.textContent = tt('hzToSettleN', [n.items.length]);
      swap(find('#hz-n-head'), headHtml(n));
      swap(find('#hz-n-mid'), midHtml(n, ctx));
      swap(find('#hz-n-chips'), chipsHtml(n, st));
      swap(find('#hz-n-groups'), groupsHtml(n, st));
      swap(find('#hz-n-foot'), footHtml(n));
    }

    /* what a newly drawn body needs: the typed search, and the card strings the next drawing is compared with */
    function wire(n, v) {
      if (v === 'fetching') fetch(H().monthOf(n.date));
      if (v === 'loading' && n.state === 'loading') load();
      if (v !== 'ok') return;
      var q = find('#hz-nq'), cards = {};
      cardList(n).forEach(function (c) { cards[c.id] = c.html; });
      toList(h.el.querySelectorAll('.hz-item')).forEach(function (el) { el.__html = cards[el.getAttribute('data-item')]; });
      q.value = st.q;
      q.addEventListener('input', function () {
        st.q = q.value;
        swap(find('#hz-n-groups'), groupsHtml(model(), st));
      });
    }

    function load() {
      if (st.loading) return;
      st.loading = true;
      ctx.load(H().STORES).then(function () { st.loading = false; again(); }, function () { st.loading = false; st.error = true; again(); });
    }
    function fetch(ym) {
      if (st.fetched[ym] === 'asking') return;
      st.fetched[ym] = 'asking';
      var no = function () { st.fetched[ym] = 'failed'; again(); };
      H().fetchMonth(ctx, ym).then(function (ok) {
        /* an answer that still does not hold the night is as good as none, and is not asked again and again */
        if (!ok) { no(); return; }
        if (model().state === 'notHere') no(); else again();
      }, no);
    }

    /* UI 5.2 step 4: the card goes 150 ms after it began to fade, the figures change where they stand, and the cursor
       goes on to the next card. Somebody typing in the search box is left there. */
    function leave(card) {
      if (card.__leaving) return;
      card.__leaving = true;
      card.classList.add('sh-gone');
      st.leaving++;
      setTimeout(function () {
        st.leaving--;
        if (!h.el.contains(card)) return;          // another night has been drawn since
        var doc = root.document, at = doc.activeElement, here = !at || at === doc.body || card.contains(at);
        var all = toList(card.parentNode.querySelectorAll('.hz-item'));
        var i = all.indexOf(card), stays = function (x) { return !x.__leaving; };
        var next = all.slice(i + 1).filter(stays)[0] || all.slice(0, i).filter(stays)[0];
        var id = next && next.getAttribute('data-item');
        card.parentNode.removeChild(card);
        paint();
        if (!here) return;
        var to = id ? toList(h.el.querySelectorAll('.hz-item')).filter(function (x) { return x.getAttribute('data-item') === id; })[0] : null;
        to = to ? to.querySelector('.hz-a') : find('#hz-nq');
        if (to) to.focus({ preventScroll: true });
      }, GONE_MS);
    }

    function saidOf(item, a, running) {
      var w;
      if (item.kind === 'unset') w = item.facts.n === 1 ? tt('hzAAllRanOne') : tt('hzAAllRan', [item.facts.n]);
      else if (a.mark) w = U().markWord(a.mark);
      else if (item.kind === 'held') w = tt(a.ran ? 'hzAWentLater' : 'hzADidNotGo');
      else w = tt(a.ran ? 'hzARan' : running && item.kind === 'empty' ? 'hzAWillNotRun' : 'hzADidNotRun');
      return tt('hzSettled', [item.kind === 'unset' ? tt('hzRanTitle') : item.title, w]);
    }

    function answer(b) {
      var key = String(b.args), cut = key.lastIndexOf(':'), id = key.slice(0, cut), i = Number(key.slice(cut + 1));
      var night = model(), item = night.items.filter(function (x) { return x.id === id; })[0];
      if (!item || !item.answers[i]) return;
      var a = item.answers[i];
      if (a.opens) {
        var to = a.opens === 'hazriBus' ? { date: st.date, busId: item.busId, itemId: item.id } : { date: st.date, itemId: item.id };
        if (third()) to.page = true;
        ctx.open(a.opens, to, b);
        return;
      }
      /* taking one's own late mark asks why, in the box of the person's night: nothing is written here */
      if (H().ownLate(ctx, item, i)) {
        var own = { crewId: String(item.crewId), date: st.date, take: item.id };
        if (third()) own.page = true;
        ctx.open('hazriPerson', own, b);
        return;
      }
      var card = b.closest('.hz-item');
      st.pending[id] = true;
      U().answerItem(ctx, card, function () { return H().answer(ctx, item, i); }, saidOf(item, a, !night.ended)).then(function (ok) {
        delete st.pending[id];
        if (ok) leave(card); else paint();
      });
    }

    function step(b) {
      var by = String(b.args);
      st.date = args.date = addDays(st.date, Number(by));
      st.shown = {};
      st.error = false;
      st.pending = {};
      paint();
      var arrow = find('.hz-arrow[data-args="' + by + '"]');
      if (arrow) arrow.focus({ preventScroll: true });
    }

    var first = model(), firstView = view(first);
    return {
      name: 'hazriNight', title: tt('hzTitle'), detent: 'large', page: !!args.page,
      body: body(first, firstView),
      /* app.js asks this after every redraw of the screen (a save, a sync) and when a sheet over this one has closed.
         While this one is covered it waits, so that the card answered above is seen to go. */
      fresh: function () { if (h && !h.el.hasAttribute('inert')) paint(); },
      onOpen: function (handle) {
        h = handle;
        var n = model();
        h.el.__night = null;
        K().on(h.el, 'hzNight', step);
        K().on(h.el, 'hzAns', answer);
        K().on(h.el, 'hzRetry', function () { st.error = false; paint(); load(); });
        K().on(h.el, 'hzMk', function (b) {
          st.chip = String(b.args);
          var m = model();
          swap(find('#hz-n-chips'), chipsHtml(m, st));
          swap(find('#hz-n-groups'), groupsHtml(m, st));
        });
        K().on(h.el, 'hzMore', function (b) {
          st.shown[b.args] = (st.shown[b.args] || PAGE_OF) + PAGE_OF;
          swap(find('#hz-n-groups'), groupsHtml(model(), st));
        });
        K().on(h.el, 'hzPerson', function (b) {
          var to = { crewId: String(b.args), date: st.date };
          if (third()) to.page = true;
          ctx.open('hazriPerson', to, b);
        });
        K().on(h.el, 'hzList', function (b) { ctx.open('nightList', {}, b); });
        K().on(h.el, 'hzMonth', function (b) { ctx.open('hazriMonth', { ym: H().monthOf(st.date), page: true }, b); });
        /* The body may be an old one: the desk draws a sheet again from its first, and the stores can change between the
           spec and the opening. So it is made afresh, and drawn only where it says something else than what was drawn:
           the kit and the desk say what they put in the body (kit.js said). Drawn twice, 164 people are laid out twice. */
        var v = view(n), html = body(n, v), box = h.el.querySelector('.k-sheet-body');
        if (!box || box.__said !== html) h.update(html);
        h.el.__night = html;
        wire(n, v);
      }
    };
  }

  /* ===== Who was on the bus ================================================================================= */

  function footer(h, button) {
    var J = root.NextJob;
    if (J && J.setFooter) J.setFooter(h, button);
  }
  /* The one write of these two sheets: held while it runs, then back to the night. */
  function save(h, b, run, said) {
    b.setAttribute('aria-disabled', 'true');
    var word = b.querySelector('span'), was = word.textContent;
    word.textContent = tt('shSaving');
    run().then(function () {
      h.close();
      var text = offline() ? tt('shSavedPhone') : said;
      if (text) K().toast(text);
    }, function () {
      b.removeAttribute('aria-disabled');
      word.textContent = was;
      K().toast(tt('shNotSaved'));
    });
  }
  function itemOf(ctx, args) {
    return H().night(cacheNow(ctx), args.date, ctx.now()).items.filter(function (i) { return i.id === args.itemId; })[0] || null;
  }
  function closedSpec(name, args) {
    return { name: name, title: tt('hzTitle'), detent: 'large', page: !!args.page, body: U().state('noOpen') };
  }

  function busSpec(args, ctx) {
    if (!ctx.can('hazri')) return closedSpec('hazriBus', args);
    var reg = busReg(ctx, args.busId), chosen = {};
    function free(seat) {
      var others = SEATS.filter(function (s) { return s !== seat && chosen[s]; }).map(function (s) { return chosen[s].crewId; });
      return H().freeOn(cacheNow(ctx), args.date, ctx.now(), seat === 'con' ? 'conductor' : 'driver')
        .filter(function (p) { return others.indexOf(p.crewId) < 0; });
    }
    function people() {
      return SEATS.filter(function (s) { return chosen[s]; }).map(function (s) { return { crewId: chosen[s].crewId, seat: s }; });
    }
    function body() {
      return '<div data-control="hazri-bus">' + K().group({ rows: SEATS.map(function (s) {
        return K().row({ act: 'hzSeat', args: s, title: wrap(tt(SEAT_WORD[s])), chevron: true,
          right: { html: '<span class="sh-wrap' + (chosen[s] ? '' : ' k-muted') + '">' + esc(chosen[s] ? chosen[s].name : tt('hzNobody')) + '</span>' } });
      }) }) + '</div>';
    }
    function button() {
      var n = people().length;
      return K().button({ label: n === 1 ? tt('hzBusSaveOne') : tt('hzBusSave', [n]), act: 'hzBusSave', disabled: !n, hint: n ? '' : tt('hzChooseOne') });
    }
    return {
      name: 'hazriBus', title: tt('hzBusTitle', [reg]), sub: tt('hzNightOf', [H().nightName(args.date)]), detent: 'large', page: !!args.page,
      body: body(), actions: [button()],
      onOpen: function (h) {
        function draw() { h.update(body()); footer(h, button()); }
        K().on(h.el, 'hzSeat', function (b) {
          var seat = String(b.args);
          footer(h, '');
          root.NextJob.pickInto(h, {
            items: free(seat).map(function (p) { return { id: p.crewId, title: p.name }; }),
            placeholder: tt('flTSeatSearch'), backLabel: tt('kitBackTo', [reg]), back: draw,
            pick: function (p) { chosen[seat] = { crewId: String(p.id), name: p.title }; draw(); }
          });
        });
        K().on(h.el, 'hzBusSave', function (b) {
          var item = itemOf(ctx, args), who = people();
          if (!item) { h.close(); return; }         // somebody else has settled it: the night shows that
          save(h, b, function () { return H().answer(ctx, item, 1, { people: who }); }, tt('hzBusSaved', [reg, who.length]));
        });
        draw();
      }
    };
  }

  /* ===== Which buses ran ==================================================================================== */

  function ranSpec(args, ctx) {
    if (!ctx.can('hazri')) return closedSpec('hazriRan', args);
    var buses = H().ranCandidates(cacheNow(ctx), args.date), picks = {}, q = '';
    buses.forEach(function (b) { if (b.ticked) picks[b.busId] = true; });
    function ids() { return buses.filter(function (b) { return picks[b.busId]; }).map(function (b) { return b.busId; }); }
    function rows() {
      var hit = buses.filter(function (b) { return !q || fold(b.reg).indexOf(fold(q)) >= 0; });
      if (!hit.length) {
        return K().row({ title: { html: '<span class="k-muted sh-wrap">' + esc(buses.length ? tt('kitNoResults', [q]) : tt('flTListNoBuses')) + '</span>' } });
      }
      return hit.map(function (b) {
        return K().row({ act: 'hzTick', args: String(b.busId), title: b.reg || b.busId, sub: b.model, right: picks[b.busId] ? { html: '<span class="fl-check">' + ic('check', 18) + '</span>' } : '' });
      }).join('');
    }
    function button() {
      var n = ids().length;
      return K().button({ label: n === 0 ? tt('hzRanSaveNone') : n === 1 ? tt('hzRanSaveOne') : tt('hzRanSave', [n]), act: 'hzRanSave' });
    }
    return {
      name: 'hazriRan', title: tt('hzRanTitle'), sub: tt('hzNightOf', [H().nightName(args.date)]), detent: 'large', page: !!args.page,
      body: '<div data-control="hazri-ran">' + K().search({ id: 'hz-rq', placeholder: tt('flTListSearch') }) + '<div class="k-group" id="hz-r-rows">' + rows() + '</div></div>',
      actions: [button()],
      onOpen: function (h) {
        var input = h.el.querySelector('#hz-rq'), box = h.el.querySelector('#hz-r-rows');
        input.value = q;
        box.innerHTML = rows();
        input.addEventListener('input', function () { q = input.value; box.innerHTML = rows(); });
        K().on(h.el, 'hzTick', function (b) {
          var id = String(b.args);
          picks[id] = !picks[id];
          box.innerHTML = rows();
          footer(h, button());
          var twin = toList(box.querySelectorAll('[data-act="hzTick"]')).filter(function (e) { return e.getAttribute('data-args') === id; })[0];
          if (twin) twin.focus({ preventScroll: true });
        });
        K().on(h.el, 'hzRanSave', function (b) {
          if (!itemOf(ctx, args)) { h.close(); return; }
          var ran = ids();
          save(h, b, function () { return H().setRan(ctx, args.date, ran); }, '');
        });
      }
    };
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('hazriNight', nightSpec, { hazri: { id: 'hazri-night', where: 'sheet:hazriNight' } });
    App.defineSheet('hazriBus', busSpec, { hazri: { id: 'hazri-bus', where: 'sheet:hazriBus' } });
    App.defineSheet('hazriRan', ranSpec, { hazri: { id: 'hazri-ran', where: 'sheet:hazriRan' } });
    App.slot('tonightTop', ENTRY);
  }

  var api = { WORDS: WORDS, nightSpec: nightSpec, busSpec: busSpec, ranSpec: ranSpec };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : globalThis);
