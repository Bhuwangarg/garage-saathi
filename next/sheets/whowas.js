/* Saathi Next -- who was on a bus that day. Plain script, ES5; global NextWhoWas and the sheet `whoWas`. Words: prefix ww.
 * Test: test_next_whowas.js (node), test_next_lookups_browser.js (in Chrome). Spec: docs/v2/plan/saathi-next-parity-ui.md
 * section 10.
 *
 * A challan or a complaint comes weeks later: who was driving that bus, that day? The duty log knows, and nobody could ask
 * it here. Two ways in: the foot of Tonight, args {}, and a bus's Crew group, args { busId } (the slots at the end).
 *
 * THE ANSWER IS THE DUTY LOG'S (duty.js index and seatHoldersIn; test_duty_index.js holds them to seatHoldersDuring, which
 * the first app asks). It says who held a seat and between what times, never which of the two drivers' seats: the log does
 * not know. A day before the log began is "Not recorded", never "nobody"; nor is anything called empty while this device's
 * first copy is still arriving.
 *
 * THE DAY is this device's own, midnight to midnight, whatever its clock is set to, and so are the times. The two midnights
 * are each asked of the calendar, so a day of 23 or 25 hours is whole too. The gate checks carry their day already
 * (screens/tonight.js writes it), so they are found by it.
 *
 * ONE INDEX PER LOG. A year of the log is 28,568 rows; it is put in order once, and again only when the log has been read
 * again. A day or a bus changed afterwards reads the few rows of that bus. */
var NextWhoWas = (function (root) {
  'use strict';

  W.register({
    wwTitle: { en: 'Who was on a bus that day', hi: 'उस दिन बस पर कौन था' },
    wwOnDay: { en: 'On another day', hi: 'किसी और दिन' },
    wwDay: { en: 'Day', hi: 'दिन' },
    wwFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },
    wwDrivers: { en: 'Drivers', hi: 'ड्राइवर' },
    wwAllDay: { en: 'all day', hi: 'पूरा दिन' },
    wwFrom: { en: 'from {0}', hi: '{0} से' },
    wwUntil: { en: 'until {0}', hi: '{0} तक' },
    wwFromUntil: { en: 'from {0} until {1}', hi: '{0} से {1} तक' },
    wwNobody: { en: 'Nobody on this seat that day', hi: 'उस दिन इस सीट पर कोई नहीं' },
    wwNotRecorded: { en: 'Not recorded. The duty log starts on {0}.', hi: 'दर्ज नहीं। ड्यूटी लॉग {0} से शुरू होता है।' },
    wwPartial: { en: 'Recorded from {0}. Before that, not known.', hi: '{0} से दर्ज है। उससे पहले का पता नहीं।' },
    wwGateOut: { en: 'Released', hi: 'छोड़ी गई' },
    wwGateAllowed: { en: 'Allowed out by the office', hi: 'ऑफ़िस ने जाने दिया' },
    wwGateOpen: { en: 'Not finished', hi: 'पूरा नहीं हुआ' },
    wwWhat: { en: 'the duty log', hi: 'ड्यूटी लॉग' }
  });

  var STORES = ['dutylog', 'gatechecks', 'drivers', 'buses'];
  var GATE_WORD = { released: 'wwGateOut', approved: 'wwGateAllowed', held: 'flTGateHeld' };      // anything else: not finished

  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function t(id, a) { return W.t(id, a); }
  function text(v) { return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/^\s+|\s+$/g, '') : ''; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function rows(name) { var l = cacheNow()[name]; return (Array.isArray(l) ? l : []).filter(function (r) { return !!r && !r._deleted; }); }
  function byId(name, id) { return rows(name).filter(function (r) { return String(r.id) === id; })[0] || null; }
  function loaded() { var c = cacheNow(); return STORES.every(function (n) { return Array.isArray(c[n]); }); }
  function regOf(b) { return b ? text(b.regNo) || String(b.id) : ''; }

  /* ===== the day (tested in node) =========================================================================== */

  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function clock(ms) { var d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  /* { from, to }: this device's midnight and the next one; null for what is no day ("", "2026-02-31") */
  function dayOf(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
    var from = new Date(y, mo, d).getTime(), to = new Date(y, mo, d + 1).getTime();
    return isFinite(from) && ymd(from) === String(day) ? { from: from, to: to } : null;
  }

  /* ===== the answer (tested in node) ======================================================================== */

  /* One entry per person, in the order they took the seat, each with the times they held it: [{ id, name, spans: [[since,
     until]] }]. Somebody logged again on the seat they hold is one stretch, and somebody who came back has two. */
  function peopleOf(ix, busId, role, day) {
    var out = [], by = Object.create(null);
    root.Duty.seatHoldersIn(ix, busId, role, day.from, day.to).forEach(function (h) {
      if (h.until <= h.since) return;                    // on and off in the same moment
      var p = by[h.crewId];
      if (!p) { p = by[h.crewId] = { id: String(h.crewId), name: text(h.crewName), spans: [] }; out.push(p); }
      var last = p.spans[p.spans.length - 1];
      if (last && h.since <= last[1]) last[1] = Math.max(last[1], h.until);
      else p.spans.push([h.since, h.until]);
      if (text(h.crewName)) p.name = text(h.crewName);
    });
    return out;
  }
  function spanText(s, day) {
    var a = s[0] > day.from, b = s[1] < day.to;
    return a && b ? t('wwFromUntil', [clock(s[0]), clock(s[1])]) : a ? t('wwFrom', [clock(s[0])]) : b ? t('wwUntil', [clock(s[1])]) : t('wwAllDay');
  }
  /* the gate checks of this bus that day, oldest first; one with no time last */
  function gatesOf(list, busId, day) {
    return (Array.isArray(list) ? list : []).filter(function (c) { return !!c && !c._deleted && String(c.busId) === busId && c.date === day; })
      .sort(function (a, b) { var x = num(a.startedAt), y = num(b.startedAt); return (x === null ? Infinity : x) === (y === null ? Infinity : y) ? 0 : (x === null ? 1 : y === null ? -1 : x - y); });
  }

  var kept = { log: null, ix: null };
  function indexNow() {
    var log = cacheNow().dutylog;
    if (kept.log !== log) kept = { log: log, ix: root.Duty.index(log) };
    return kept.ix;
  }

  /* ===== drawing ============================================================================================ */

  function wrap(s) { return { html: '<span class="sh-wrap">' + esc(s) + '</span>' }; }
  function footHtml(now) {
    var T = root.NextToday, at = null;
    try { at = T && T.util && T.util.lastSyncAt ? T.util.lastSyncAt() : null; } catch (e) { at = null; }
    return '<p class="k-foot">' + esc(at ? t('shUpdated', [K().ago(at, now)]) : t('shNotUpdated')) + '</p>';
  }
  function seatHtml(head, people, day, open) {
    var K1 = K();
    return K1.group({ head: head, rows: people.length ? people.map(function (p) {
      var d = byId('drivers', p.id), name = (d && text(d.name)) || p.name || p.id;
      var o = { avatar: { id: p.id, name: name, src: d ? root.NextFleet.faceOf(d) : '' }, title: name, sub: wrap(p.spans.map(function (s) { return spanText(s, day); }).join(' \u00b7 ')) };
      if (open && d) { o.act = 'wwPerson'; o.args = p.id; o.chevron = true; }      // the log remembers people who are gone; their sheet is not
      return K1.row(o);
    }) : [K1.row({ title: { html: '<span class="k-muted">' + esc(t('wwNobody')) + '</span>' } })] });
  }
  function gateHtml(gates) {
    if (!gates.length) return '';
    return K().group({ head: t('flGTitle'), rows: gates.map(function (c) {
      var d = c.driverId ? byId('drivers', String(c.driverId)) : null, at = num(c.startedAt);
      var state = t(Object.prototype.hasOwnProperty.call(GATE_WORD, c.status) ? GATE_WORD[c.status] : 'wwGateOpen');
      return K().row({ title: text(c.driverName) || (d && text(d.name)) || '\u2014', sub: wrap((at === null ? '' : clock(at) + ' \u00b7 ') + state) });
    }) });
  }
  /* what the log says of one bus on one day; `open`: a tap on a person opens them */
  function answerHtml(busId, dayStr, now, open) {
    var day = dayOf(dayStr);
    if (!busId || !day || day.from > now) return '';      // no day, or one that has not begun: nothing to say of it
    var ix = indexNow(), start = ix.from;
    if (start === null || day.to <= start) {
      var when = start === null ? '' : K().day(start, new Date(start).getFullYear() !== new Date(now).getFullYear());
      return K().empty({ icon: 'clock', title: t('wwNotRecorded', [when || '\u2014']) });
    }
    return (start > day.from ? '<p class="sh-fact">' + esc(t('wwPartial', [clock(start)])) + '</p>' : '') +
      seatHtml(t('wwDrivers'), peopleOf(ix, busId, 'driver', day), day, open) +
      seatHtml(t('n4FlConductor'), peopleOf(ix, busId, 'conductor', day), day, open) +
      gateHtml(gatesOf(cacheNow().gatechecks, busId, dayStr)) + footHtml(now);
  }

  /* the bus finder: every bus by number, spaces dropped on both sides */
  function squash(s) { return String(s).toLowerCase().replace(/\s+/g, ''); }
  function findBus(q) {
    var want = squash(q);
    return rows('buses').filter(function (b) { return squash(regOf(b)).indexOf(want) >= 0; })
      .sort(function (a, b) { var x = regOf(a), y = regOf(b); return x < y ? -1 : x > y ? 1 : 0; });
  }

  function whoWasSpec(args, ctx) {
    var K1 = K();
    if (!ctx.can('assignDriver')) {
      return { name: 'whoWas', title: t('wwTitle'), detent: 'medium', body: K1.empty({ icon: 'lock', title: t('shNoOpen'), sub: t('shAsk') }) };
    }
    var st = { busId: args && args.busId !== undefined && args.busId !== null ? String(args.busId) : '', day: ymd(ctx.now()), q: '', failed: false };
    var redraw = null;
    function again() { if (redraw) K1.afterPress(redraw); }
    function coming() { return ctx.arriving ? ctx.arriving(again) : ''; }

    function busRight() {
      var b = st.busId ? byId('buses', st.busId) : null;
      return b ? esc(regOf(b)) : st.busId && (!loaded() || coming()) ? '' : '<span class="ct-tint">' + esc(t('ctChoose')) + '</span>';
    }
    function viewHtml(answer) {
      return K1.group({ rows: [
        K1.row({ act: 'wwBus', title: t('n4FlBusField'), right: { html: '<span id="ww-reg">' + busRight() + '</span>' }, chevron: true, control: 'whowas-bus' }),
        '<label class="k-field" for="ww-day"><span class="k-field-l">' + esc(t('wwDay')) + '</span><input class="k-field-in" id="ww-day" type="date" max="' + ymd(ctx.now()) + '" value="' + esc(st.day) + '"></label>'
      ] }) + '<div id="ww-answer" data-control="whowas-answer">' + answer + '</div>';
    }
    function region() {
      if (!st.busId) return '';
      if (st.failed) return K1.error({ title: t('shCouldNot', [t('wwWhat')]), act: 'wwRetry' });
      if (!loaded()) return K1.skeleton(3);
      var wait = coming();
      if (wait) return K1.skeleton(3) + '<p class="k-foot">' + esc(wait) + '</p>';      // a seat may only look empty yet
      return answerHtml(st.busId, st.day, ctx.now(), ctx.can('crewPerf'));
    }
    function finderRows() {
      if (!Array.isArray(cacheNow().buses)) return K1.skeleton(5);
      var hits = findBus(st.q), wait = coming();
      if (!hits.length && wait) return K1.skeleton(3) + '<p class="k-foot">' + esc(wait) + '</p>';
      if (!hits.length && !squash(st.q)) return K1.empty({ icon: 'bus', title: t('n4FlNoBuses') });
      if (!hits.length) return '<p class="k-foot">' + esc(t('shNothing', [st.q.replace(/^\s+|\s+$/g, '')])) + '</p>';
      return K1.group({ rows: hits.map(function (b) {
        return K1.row({ act: 'wwPickBus', args: String(b.id), title: regOf(b), sub: wrap([text(b.model), text(b.company)].filter(Boolean).join(' \u00b7 ')) });
      }) });
    }

    return {
      name: 'whoWas', title: t('wwTitle'), detent: 'large', body: viewHtml(''),
      onOpen: function (h) {
        var el = h.el, step = null;
        function q(sel) { return el.querySelector(sel); }
        function drawAnswer() { var o = q('#ww-answer'); if (o) o.innerHTML = region(); }
        function drawFinder() { var o = q('#ww-list'); if (o) o.innerHTML = finderRows(); }
        /* The day drawn is the day in the box. The box keeps its own events: choosing a day to look at is not typing that
           could be lost, so closing asks nothing. */
        function wireDay() {
          var box = q('#ww-day');
          if (!box) return;
          function changed(ev) {
            ev.stopPropagation();
            if (box.value === st.day) return;
            st.day = box.value;
            later();
          }
          box.addEventListener('input', changed);
          box.addEventListener('change', changed);
        }
        function later() { K1.afterPress(drawAnswer); }
        function view() { h.update(viewHtml(region())); wireDay(); }
        /* the stores or the rest of the first copy came: whichever view is open, and in it only what they change */
        redraw = function () {
          drawFinder();
          var r = q('#ww-reg');
          if (r) r.innerHTML = busRight();
          drawAnswer();
        };
        function load() {
          Promise.resolve(ctx.load(STORES)).then(function () { st.failed = false; again(); }, function () { st.failed = true; again(); });
        }
        K1.on(el, 'wwBus', function (b) {
          st.q = '';
          step = root.NextStep.open(h, { body: K1.search({ id: 'ww-bq', placeholder: t('wwFindBus') }) + '<div id="ww-list">' + finderRows() + '</div>', onBack: view, from: b });
          var box = q('#ww-bq'), typing = root.NextFleet.perFrame(drawFinder);
          if (!box) return;
          box.addEventListener('input', function () { st.q = box.value; typing(); });
          box.addEventListener('keydown', function (ev) {
            if (ev.key !== 'ArrowDown') return;
            var first = q('#ww-list [data-act="wwPickBus"]');
            if (first) { ev.preventDefault(); first.focus(); }
          });
        });
        K1.on(el, 'wwPickBus', function (b) { st.busId = String(b.args); if (step) step.end(); });
        K1.on(el, 'wwPerson', function (b) { ctx.open('person', { id: String(b.args) }, b); });
        K1.on(el, 'wwRetry', function () { st.failed = false; drawAnswer(); load(); });
        view();                       // from the state: the desk puts this sheet back with the body it first had
        if (!loaded()) load();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('whoWas', whoWasSpec, { assignDriver: { id: 'whowas-answer', where: 'sheet:whoWas' } });
    App.slot('tonightFoot', { cap: 'assignDriver', sheet: 'whoWas', icon: 'clock', order: 30, control: 'tonight-whowas', args: function () { return {}; }, title: function () { return t('wwTitle'); } });
    App.slot('busCrew', { cap: 'assignDriver', sheet: 'whoWas', icon: 'clock', order: 20, control: 'bus-onanotherday', args: function (ctx, bus) { return { busId: String(bus.id) }; }, title: function () { return t('wwOnDay'); } });
  }

  var api = { dayOf: dayOf, peopleOf: peopleOf, gatesOf: gatesOf, answerHtml: answerHtml, findBus: findBus, STORES: STORES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
