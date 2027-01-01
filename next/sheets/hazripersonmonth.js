/* Saathi Next -- one person's month of the crew hazri: what he did each night, Send it on WhatsApp, and the row on his
 * person sheet that opens it. Plain script, ES5; global NextHazriPersonMonth. Words: prefix hz. Styles: hazri.css and the
 * kit's. Spec: docs/v2/plan/crew-hazri-ui.md sections 4.4 and 9. Tests: test_next_hazri_personmonth.js (node),
 * test_next_hazri_personmonth_browser.js (Chrome).
 *
 * It decides no mark and writes nothing: the nights come worked out from NextHazri (hazri.js), and Send only opens
 * WhatsApp. The app cannot know whether the message went (UX 3.7). */
var NextHazriPersonMonth = (function (root) {
  'use strict';

  if (typeof W !== 'undefined') {
    W.register({
      hzNightsUnit: { en: 'nights', hi: 'रातें' },
      hzNightUnit: { en: 'night', hi: 'रात' },
      hzEachNight: { en: 'Each night', hi: 'हर रात' },
      hzNotEnded: { en: 'Not ended', hi: 'अभी खत्म नहीं' },
      hzRunNr: { en: '{0} to {1}: not recorded', hi: '{0} से {1}: दर्ज नहीं' },
      hzLeftOn: { en: 'Left the crew on {0}', hi: '{0} को क्रू छोड़ा' },
      hzSend: { en: 'Send his month on WhatsApp', hi: 'उसका महीना WhatsApp पर भेजें' },
      hzSendWhy: { en: 'Close the month first. It may still change.', hi: 'पहले महीना बंद करें। अभी बदल सकता है।' },
      hzCopied: { en: 'The message is copied too. Paste it in WhatsApp if it does not open.', hi: 'संदेश कॉपी भी हो गया है। WhatsApp न खुले तो उसमें पेस्ट करें।' },
      hzMsgHead: { en: 'Mahalaxmi Travels: hazri for {0}', hi: 'महालक्ष्मी ट्रैवल्स: {0} की हाज़िरी' },
      hzMsgDuty: { en: 'On duty: {0} nights', hi: 'ड्यूटी पर: {0} रातें' },
      hzMsgDutyOne: { en: 'On duty: 1 night', hi: 'ड्यूटी पर: 1 रात' },
      hzMsgOthers: { en: 'Off: {0} · Leave: {1} · Absent: {2}', hi: 'खाली: {0} · अवकाश: {1} · ग़ैरहाज़िर: {2}' },
      hzMsgDates: { en: '{0}: {1}', hi: '{0}: {1}' },
      hzDutyNights: { en: 'Duty nights in {0}', hi: '{0} में ड्यूटी की रातें' },
      adPl_hazriPersonMonth: { en: 'Hazri: a person\'s month', hi: 'हाज़िरी: एक व्यक्ति का महीना' }
    });
  }

  var IST_ZONE = 'Asia/Kolkata';
  var SEAT_WORD = { d1: 'flTSeatD1', d2: 'flTSeatD2', con: 'flTSeatCon' };       // tonight.js's words, read and not registered
  var MARK_ID = { off: 'hzOff', leave: 'hzLeave', absent: 'hzAbsent' };

  function H() { return root.NextHazri; }
  function U() { return root.NextHazriUi; }
  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function t(id, a) { return W.t(id, a); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function locale(lang) { return (lang || W.lang()) === 'hi' ? 'hi-IN' : 'en-IN'; }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function loaded(cache) { return H().STORES.every(function (s) { return Array.isArray(cache[s]); }); }
  /* The month of tonight's night. The duty nights row asks it three times as the person sheet opens and his month once
     more (0.1 to 0.3 ms each at 6x: nightOf writes the date out), and it is the same until the night ends: kept with the
     night's bounds, and worked out again for a time outside them. */
  var night0 = null;
  function thisMonth(now) {
    var n = night0;
    if (n && now >= n.start && now < n.end) return n.ym;
    var date = H().nightOf(now), b = H().nightBounds(date);
    night0 = { start: b.start, end: b.end, ym: H().monthOf(date) };
    return night0.ym;
  }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }

  /* A night is a date of the calendar, held at noon UTC and read back in UTC, so no phone's zone moves it. */
  function noon(date) { return new Date(date + 'T12:00:00Z'); }
  /* Chrome 109 is slow to name a date (toLocaleDateString: 14 ms of B3's 31 ms of script at 6x, the profile of 27 Dec, for
     a month's 31 weekdays), and a name is the same every time it is asked in the same language: each is asked once. A
     weekday's short name depends on the weekday alone, so a language has seven. */
  var named = Object.create(null);
  function once(key, make) { return named[key] !== undefined ? named[key] : (named[key] = make()); }
  function monthWord(ym, lang) {
    var loc = locale(lang);
    return once('w|' + loc + '|' + ym, function () { return noon(ym + '-15').toLocaleDateString(loc, { month: 'long', timeZone: 'UTC' }); });
  }
  function monthTitle(ym, lang) {
    var loc = locale(lang);
    return once('t|' + loc + '|' + ym, function () { return noon(ym + '-15').toLocaleDateString(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }); });
  }
  function weekday(date) {
    var loc = locale(), d = noon(date);
    return once('d|' + loc + '|' + d.getUTCDay(), function () { return d.toLocaleDateString(loc, { weekday: 'short', timeZone: 'UTC' }); });
  }
  function addMonths(ym, n) {
    var i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n, y = Math.floor(i / 12);
    return y + '-' + two(i - y * 12 + 1);
  }
  function lastDay(ym) { return ym + '-' + two(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate()); }
  /* "Fri, 26 Dec": a night's row title, 31 to a month. The kit's day (U().dayShort) adds the year only to a date of
     another year than its clock's, which is the app's (ctx.now, app.js). So a night of `year`, the year it is now, has
     the same title every time in the same language, and it is kept: 1.4 to 1.9 ms of B3's script at 6x (the profiles of
     27 Dec, round 2). A night of another year is said afresh each time, as the kit says it. */
  function dayTitle(date, year) {
    if (Number(date.slice(0, 4)) !== year) return weekday(date) + ', ' + U().dayShort(date);
    return once('n|' + W.lang() + '|' + date, function () { return weekday(date) + ', ' + U().dayShort(date); });
  }
  function closedDay(at, lang, month) {
    return new Date(at).toLocaleDateString(locale(lang), { day: 'numeric', month: month, year: 'numeric', timeZone: IST_ZONE });
  }

  /* ===== the message (UI 9.4) =============================================================================== */

  /* Both languages whatever the sender's app is set to: he may not read the one the office does. `month` is
     NextHazri.month's model, of which only the month and who closed it are used. */
  function message(person, month) {
    function block(lang) {
      var w = function (id, a) { return W.tIn(lang, id, a); };
      var n = person.totals;
      var lines = [
        w('hzMsgHead', [monthTitle(month.ym, lang)]),
        person.name + ', ' + w(person.role === 'conductor' ? 'n4FlRoleConductor' : 'n4FlRoleDriver'),
        n.duty === 1 ? w('hzMsgDutyOne') : w('hzMsgDuty', [n.duty]),
        w('hzMsgOthers', [n.off, n.leave, n.absent])
      ];
      ['off', 'leave', 'absent'].forEach(function (mark) {
        var days = person.nights.filter(function (c) { return c.s === mark; }).map(function (c) { return Number(c.date.slice(8)); });
        if (days.length) lines.push(w('hzMsgDates', [w(MARK_ID[mark]), days.join(', ') + ' ' + monthWord(month.ym, lang)]));
      });
      if (month.closed) lines.push(w('hzClosedBy', [closedDay(month.closed.at, lang, 'long'), month.closed.byName]));
      return lines.join('\n');
    }
    return block('hi') + '\n\n' + block('en');
  }

  /* UI 9.1's table. why '' is the only state in which the button sends. A month that may still change is not sent, and a
     number on two records would hand one man another's month. */
  function sendState(rec, drivers, month) {
    if (!month.closed) return { why: t('hzSendWhy'), last10: null };     // whose number it is matters only once it can be sent
    var own = H().ownNumber(rec || {}, drivers);
    var why = '';
    if (own.shared.length) why = t('hzShared', [own.shared[0].name]);
    else if (!own.last10) why = t('hzNoNumber');
    return { why: why, last10: why ? null : own.last10 };
  }

  /* ===== the nights ========================================================================================= */

  function openNight(date, counted) {
    return K().row({ act: 'hzNight', args: date, title: H().nightName(date), sub: t('hzCounted', [U().markWord(counted)]),
      right: { html: U().badge('settle') }, chevron: true });
  }
  function muted(text) { return K().row({ title: { html: '<span class="k-muted sh-wrap">' + esc(text) + '</span>' } }); }

  function nightRow(cell, mark, before, tonight, year) {
    var sub = '';
    if (tonight) sub = t('hzNotEnded');
    else if (mark === 'duty') sub = [cell.reg, SEAT_WORD[cell.seat] ? t(SEAT_WORD[cell.seat]) : ''].filter(Boolean).join(' · ');
    /* said once, on the first night of the run */
    else if (mark === 'leave' && cell.until && !(before && before.s === 'leave')) sub = t('hzUntilShort', [U().dayShort(cell.until)]);
    return K().row({ act: 'hzNight', args: cell.date, title: dayTitle(cell.date, year), sub: sub || undefined,
      right: { html: U().badge(cell.open ? 'settle' : mark) }, chevron: true });
  }

  /* `year`: the year it is now where the app is (its clock, ctx.now), which a night's title is said by */
  function nightRows(person, month, tonight, year) {
    var cells = person.nights, left = person.leftOn, rows = [], run = [], d;
    /* Somebody on no night of the month has no cells: every night of it that has ended is one he was not recorded. */
    if (!cells.length) {
      cells = [];
      for (d = 1; d <= month.n; d++) {
        var date = month.ym + '-' + two(d);
        if (date < tonight) cells.push({ date: date, s: 'nr' });
      }
    }
    function flush() {
      if (!run.length) return;
      var a = U().dayShort(run[0]);
      rows.push(muted(run.length === 1 ? t('hzRunNr', [a, a]) : t('hzRunNr', [a, U().dayShort(run[run.length - 1])])));
      run = [];
    }
    cells.forEach(function (cell, i) {
      if (left && cell.date > left) return;                  // after he left there is nothing to record
      if (cell.s === 'nr') { run.push(cell.date); return; }
      var mark = cell.s === 'future' ? cell.mark : cell.s;
      if (!mark) return;
      flush();
      rows.push(nightRow(cell, mark, cells[i - 1], cell.date === tonight && cell.s === 'future', year));
    });
    flush();
    if (left && H().monthOf(left) <= month.ym) rows.push(muted(t('hzLeftOn', [U().dayShort(left)])));
    return rows;
  }

  function monthBody(person, month, tonight, year) {
    var n = person.totals;
    var tiles = '<div class="k-tiles hz-tiles">' + ['duty', 'off', 'leave', 'absent'].map(function (mark) {
      return K().tile({ label: U().markWord(mark), value: n[mark], unit: mark === 'duty' ? t(n[mark] === 1 ? 'hzNightUnit' : 'hzNightsUnit') : undefined });
    }).join('') + '</div>';
    var open = person.nights.filter(function (c) { return c.open; }).map(function (c) {
      return openNight(c.date, c.s === 'future' ? c.mark : c.s);
    });
    var rows = nightRows(person, month, tonight, year);
    return tiles + (open.length ? K().group({ head: t('hzToSettle'), rows: open }) : '') +
      (rows.length ? K().group({ head: t('hzEachNight'), rows: rows }) : '');
  }

  /* ===== the sheet ========================================================================================== */

  function sheet(args, ctx) {
    args = args || {};
    var crewId = String(args.crewId);
    if (!ctx.can('hazri')) return { name: 'hazriPersonMonth', title: t('hzTitle'), detent: 'large', page: !!args.page, body: U().state('noOpen') };

    var st = { ym: args.ym || thisMonth(ctx.now()), asked: {}, failed: false, opened: false };
    var h = null;

    /* the first live record of a store with that id, as filter(...)[0] found it, without reading the rest of the store */
    function liveById(rows, id) {
      for (var i = 0; i < rows.length; i++) { var r = rows[i]; if (r && !r._deleted && String(r.id) === id) return r; }
      return null;
    }
    function record() { return liveById(cacheNow().drivers || [], crewId); }
    function title() { var d = record(); return d && d.name ? String(d.name) : t('hzTitle'); }
    function sub() {
      var d = record();
      if (!d) return '';
      var bus = liveById(cacheNow().buses || [], String(d.busId));
      var role = t(d.crewRole === 'conductor' ? 'n4FlRoleConductor' : 'n4FlRoleDriver');
      return d.status !== 'left' && d.status !== 'archived' && bus ? role + ' · ' + String(bus.regNo || bus.id) : role;
    }

    /* A month the phone does not hold is asked for once; while there is no signal it is not asked, so it can be later. */
    function ask(ym) {
      if (st.asked[ym] !== undefined) return st.asked[ym];
      if (offline()) return false;
      st.asked[ym] = true;
      H().fetchMonth(ctx, ym).then(function (ok) { st.asked[ym] = !!ok; draw(); });
      return true;
    }

    /* The body and the footer from one reading of the month: his nights, and what it says of the month itself. */
    function view() {
      var cache = cacheNow(), now = ctx.now(), ym = st.ym;
      var month = {}, person = H().personMonth(cache, crewId, ym, now, month);
      var arriving = ctx.arriving ? ctx.arriving(draw) : '';
      var prev = addMonths(ym, -1);
      /* the last night of the month before is 'before' only where the hazri's first night is known to be later. It cannot
         be while the first night is in a month before this one (month.first is its month), and then it is not asked:
         asked, a night builds its whole model. */
      var noEarlier = month.state !== 'loading' && month.first >= ym && H().night(cache, lastDay(prev), now).state === 'before';
      var bar = U().bar({
        title: monthTitle(ym),
        before: { act: 'hzBefore', label: t('hzMonthBefore'), why: noEarlier ? t('hzFirstNight', [monthTitle(month.first)]) : null },
        after: { act: 'hzAfter', label: t('hzMonthAfter'), why: ym >= thisMonth(now) ? t('hzThisMonth') : null }
      });
      var line = month.closed
        ? U().stateLine({ text: t('hzClosedBy', [closedDay(month.closed.at, W.lang(), 'short'), month.closed.byName]), icon: 'check', ok: true })
        : U().stateLine({ text: t('hzOpen') });
      var body, why = '', rec = record();
      if (st.failed && month.state === 'loading') {
        body = U().state('loadError', { what: monthTitle(ym), act: 'hzRetry' });
        why = t('hzWaitArrive');
      } else if (month.state === 'loading') {
        body = line + U().note(ctx, draw) + K().skeleton(6);
        why = t('hzWaitArrive');
      } else if (month.state === 'before') {
        body = U().state('before', { first: H().night(cache, st.ym + '-01', now).first });
      } else if (month.state === 'notHere') {
        body = ask(ym) ? K().skeleton(6) : U().state('notHere', { what: monthTitle(ym) });
        why = t('shOffline');
      } else {
        body = line + U().note(ctx, draw) + monthBody(person, month, H().nightOf(now), new Date(now).getFullYear());
        if (arriving) why = t('hzWaitArrive');           // the other record with his number may not be here yet
      }
      if (!why) why = sendState(rec, cache.drivers || [], month).why;
      return {
        body: '<div data-control="hazri-person-month">' + bar + body + '</div>',
        foot: K().button({ label: t('hzSend'), icon: 'chat', act: 'hzSend', disabled: !!why, hint: why || undefined })
      };
    }

    function draw(focus) {
      if (!h || !h.el.isConnected) return;
      var v = view(), foot = h.el.querySelector('.k-sheet-act');
      ['title', 'sub'].forEach(function (k) {
        var line = h.el.querySelector('.k-sheet-' + k), now = k === 'title' ? title() : sub();
        if (line && line.textContent !== now) line.textContent = now;
      });
      if (typeof focus === 'string') h.update(v.body); else h.renew(v.body);
      if (foot && foot.__hz !== v.foot) { foot.innerHTML = v.foot; foot.__hz = v.foot; }
      if (typeof focus === 'string') {
        var el = h.el.querySelector('[data-act="' + focus + '"]');
        if (el) el.focus({ preventScroll: true });
      }
    }

    function load() {
      st.failed = false;
      if (loaded(cacheNow())) return;
      Promise.resolve(ctx.load(H().STORES)).then(function () { draw(); }, function () { st.failed = true; draw(); });
    }

    /* asked again at the tap: the month may have been closed, or a number changed, since the button was drawn */
    function send() {
      var cache = cacheNow(), now = ctx.now(), month = {}, person = H().personMonth(cache, crewId, st.ym, now, month);
      var state = sendState(record(), cache.drivers || [], month);
      if (month.state !== 'ok' || state.why) { draw(); if (state.why) K().toast(state.why); return; }
      var text = message(person, month);
      root.open('https://wa.me/91' + state.last10 + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
      if (U().dials(ctx)) return;
      /* WhatsApp Web may not open on the office PC, so the words go on the clipboard too; said only if they did */
      var clip = root.navigator && root.navigator.clipboard;
      if (clip && clip.writeText) clip.writeText(text).then(function () { K().toast(t('hzCopied')); }, function () {});
    }

    var first = view();
    return {
      name: 'hazriPersonMonth', title: title(), sub: sub(), detent: 'large', page: !!args.page,
      body: first.body, actions: [first.foot],
      fresh: function () { draw(); },
      onOpen: function (handle) {
        h = handle;
        function step(n, act) { return function () { st.ym = addMonths(st.ym, n); draw(act); }; }
        K().on(h.el, 'hzBefore', step(-1, 'hzBefore'));
        K().on(h.el, 'hzAfter', step(1, 'hzAfter'));
        K().on(h.el, 'hzRetry', function () { load(); draw(); });
        K().on(h.el, 'hzSend', send);
        K().on(h.el, 'hzNight', function (b) { ctx.open('hazriPerson', { crewId: crewId, date: String(b.args), page: true }, b); });
        /* the desk draws a sheet again from its first body and footer, which are stale by then */
        if (st.opened) draw();
        st.opened = true;
        load();
      }
    };
  }

  /* ===== the row on the person sheet (UI 4.4) ================================================================ */

  function onRoster(ctx, d) { return !!(H() && d && H().onHazri(d, ctx.rows('users'))); }

  var asking = false;
  /* His On duty nights this month, or nothing until what it is counted from is on the phone: a 0 read from a store not
     yet read would be said as a fact. Then the open sheets are drawn again. */
  function dutyFigure(ctx, d) {
    var cache = cacheNow();
    if (!loaded(cache)) {
      if (!asking && ctx.load) {
        asking = true;
        Promise.resolve(ctx.load(H().STORES)).then(function () {
          asking = false;
          if (loaded(cacheNow()) && ctx.redraw) ctx.redraw();
        }, function () { asking = false; });
      }
      return null;
    }
    if (ctx.arriving && ctx.arriving()) return null;
    var now = ctx.now();
    return { text: String(H().personMonth(cache, d.id, thisMonth(now), now).totals.duty) };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('hazriPersonMonth', sheet, { hazri: { id: 'hazri-person-month', where: 'sheet:hazriPersonMonth' } });
    App.slot('personHazri', {
      cap: 'hazri', sheet: 'hazriPersonMonth', icon: 'calendar', order: 10, control: 'hazri-person-month',
      title: function (ctx, d) { return onRoster(ctx, d) ? t('hzDutyNights', [monthWord(thisMonth(ctx.now()))]) : null; },
      right: dutyFigure,
      args: function (ctx, d) { return { crewId: d.id, ym: thisMonth(ctx.now()) }; }
    });
  }

  var api = { message: message, sendState: sendState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
