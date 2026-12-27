/* Saathi Next -- "Hazri for the month": how many nights each person did, the file for salary, the owner's Close, and the
 * row on People. Plain script, ES5; global NextHazriMonth. Words: prefix hz. Styles: hazri.css. Spec:
 * docs/v2/plan/crew-hazri-ui.md sections 4.3 and 8. Tests: test_next_hazri_month.js (node),
 * test_next_hazri_month_browser.js (Chrome).
 *
 * It decides no mark and reads no record: NextHazri.month (hazri.js) hands it the month already worked out, and Close and
 * older months go to the server through NextHazri too. */
var NextHazriMonth = (function (root) {
  'use strict';

  if (typeof W !== 'undefined') {
    W.register({
      hzMonthTitle: { en: 'Hazri for the month', hi: 'महीने की हाज़िरी' },
      hzLateN: { en: 'Arrived after closing · {0}', hi: 'बंद होने के बाद पहुंची · {0}' },
      hzLateSub: { en: 'Night of {0} · {1} · {2}', hi: '{0} की रात · {1} · {2}' },
      hzTotals: { en: '{0} duty nights · {1} leave · {2} absent · {3} off', hi: 'ड्यूटी {0} रातें · छुट्टी {1} · ग़ैरहाज़िर {2} · खाली {3}' },
      hzDownload: { en: 'Download for Excel', hi: 'Excel के लिए डाउनलोड करें' },
      hzDownloadSub: { en: '{0} · {1} people', hi: '{0} · {1} लोग' },
      hzDownloaded: { en: 'Downloaded {0}', hi: '{0} डाउनलोड हुई' },
      hzDrivers: { en: 'Drivers', hi: 'ड्राइवर' },
      hzConductors: { en: 'Conductors', hi: 'कंडक्टर' },
      hzName: { en: 'Name', hi: 'नाम' },
      hzLD: { en: 'D', hi: 'ड' },
      hzLO: { en: 'O', hi: 'ख' },
      hzLL: { en: 'L', hi: 'छ' },
      hzLA: { en: 'A', hi: 'ग' },
      hzRowAria: { en: '{0}, {1}: {2} on duty, {3} off, {4} leave, {5} absent', hi: '{0}, {1}: ड्यूटी पर {2}, खाली {3}, छुट्टी {4}, ग़ैरहाज़िर {5}' },
      hzClose: { en: 'Close {0}', hi: '{0} बंद करें' },
      hzSettleFirst: { en: 'Settle {0} items first', hi: 'पहले {0} तय करें' },
      hzSettleFirstOne: { en: 'Settle 1 item first', hi: 'पहले 1 तय करें' },
      hzMonthNotEnded: { en: 'The month ends at {t} on {0}.', hi: 'महीना {0} को सुबह {t} बजे खत्म होगा।' },
      hzCloseQ: { en: 'Close {0}?', hi: '{0} बंद करें?' },
      hzCloseBody: { en: '{0} people, {1} nights. After this, only you can change a mark in {2}, and each change needs a reason.', hi: '{0} लोग, {1} रातें। इसके बाद {2} में सिर्फ़ आप हाज़िरी बदल सकेंगे, और हर बदलाव के लिए वजह लिखनी होगी।' },
      hzCloseOk: { en: 'Close the month', hi: 'महीना बंद करें' },
      hzNotNow: { en: 'Not now', hi: 'अभी नहीं' },
      hzClosing: { en: 'Closing', hi: 'बंद हो रहा है' },
      hzClosed: { en: '{0} is closed', hi: '{0} बंद हो गया' },
      adPl_hazriMonth: { en: 'Hazri for the month', hi: 'महीने की हाज़िरी' }
    });
  }

  var IST = 19800000;
  var PAGE_ROWS = 200;
  var LETTER = { duty: 'D', off: 'O', leave: 'L', absent: 'A' };
  var MARKS = ['duty', 'off', 'leave', 'absent'];
  var LETTER_WORD = { duty: 'hzLD', off: 'hzLO', leave: 'hzLL', absent: 'hzLA' };
  var COL = { duty: 'var(--ink)', off: 'var(--fill-hover)', leave: 'var(--blue)', absent: 'var(--red)', settle: 'var(--amber)' };

  function H() { return root.NextHazri; }
  function U() { return root.NextHazriUi; }
  function K() { return root.Kit; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function count(n) { return Number(n || 0).toLocaleString('en-IN'); }
  function monthStep(ym, by) {
    var p = ym.split('-'), n = Number(p[0]) * 12 + Number(p[1]) - 1 + by;
    var m = n % 12 + 1;
    return Math.floor(n / 12) + '-' + (m < 10 ? '0' : '') + m;
  }
  function currentMonth(ctx) { return H().monthOf(H().nightOf(ctx.now())); }
  function cacheOf(ctx) {
    var c = {};
    H().STORES.forEach(function (s) { c[s] = ctx.rows(s); });
    return c;
  }
  /* '2 Jan 2027', in India's day whatever the phone's zone */
  function dayLong(ms) {
    return new Date(Number(ms) + IST).toLocaleDateString(W.lang() === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function dayEnglish(ms) {
    return new Date(Number(ms) + IST).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  /* One element per person, painted by two layers: 31 elements a row drew three to six times slower (UI §15). Each night
     is a stop from i/N to (i+1)/N with a 1px gap before the next, and "not recorded" is a dash on top of nothing. */
  function stripStyle(marks) {
    var N = marks.length, dash = [], fill = [];
    for (var i = 0; i < N; i++) {
      var a = +(i * 100 / N).toFixed(3) + '%', b = +((i + 1) * 100 / N).toFixed(3) + '%', e = 'calc(' + b + ' - 1px)';
      fill.push((COL[marks[i]] || 'transparent') + ' ' + a + ' ' + e, 'transparent ' + e + ' ' + b);
      dash.push((marks[i] === 'nr' ? 'var(--chevron)' : 'transparent') + ' ' + a + ' ' + e, 'transparent ' + e + ' ' + b);
    }
    return 'background-image:linear-gradient(to right,' + dash.join(',') + '),linear-gradient(to right,' + fill.join(',') + ')';
  }

  /* ===== the file =========================================================================================== */

  function quoted(x) { return '"' + String(x === null || x === undefined ? '' : x).replace(/"/g, '""') + '"'; }
  /* a name that begins like a formula is kept a name by Excel */
  function safe(x) { var s = String(x || ''); return /^[=+\-@]/.test(s) ? '\'' + s : s; }
  function cell(n) {
    if (n.s === 'future') return '';
    if (n.s === 'nr') return '-';
    return LETTER[n.s] + (n.open ? '?' : '');
  }
  /* English whatever the app is set to, and nothing but names, roles, letters and totals: no number, bus or reason
     (UI §8.4). o { now, by }: when it was downloaded and by whom. */
  function csv(month, o) {
    var en = function (id, a) { return W.tIn('en', id, a); };
    var line = function (cells) { return cells.map(quoted).join(','); };
    var nights = [], i;
    for (i = 1; i <= month.n; i++) nights.push(i);
    var lines = [
      line([en('hzTitle'), U().monthName(month.ym, 'en')]),
      line([month.closed ? en('hzClosedBy', [dayEnglish(month.closed.at), month.closed.byName]) : en('hzOpen')]),
      line(['Downloaded on ' + dayEnglish(o.now) + ' at ' + U().clock(o.now) + ' by ' + o.by]),
      line(['']),
      line([en('hzName'), 'Role'].concat(nights, [en('hzDuty'), en('hzOff'), en('hzLeave'), en('hzAbsent')]))
    ];
    month.people.forEach(function (p) {
      lines.push(line([safe(p.name), en(p.role === 'conductor' ? 'flTRoleCon' : 'flTRoleDriver')].concat(p.nights.map(cell),
        MARKS.map(function (m) { return p.totals[m]; }))));
    });
    lines.push(line(['']), line(['D = On duty, O = Off, L = Leave, A = Absent, ? = still to settle, - = not recorded, blank = not ended']));
    return '\ufeff' + lines.join('\r\n');
  }

  /* ===== drawing ============================================================================================ */

  function roleWord(role) { return tt(role === 'conductor' ? 'flTRoleCon' : 'flTRoleDriver'); }
  function openCount(month) { return month.open.reduce(function (n, x) { return n + x.n; }, 0); }
  function disabledAs(html, why) { return html.replace('<button type="button"', '<button type="button" aria-disabled="true" data-why="' + esc(why) + '"'); }

  function barHtml(ctx, v, m) {
    var beforeWhy = null;
    /* At the hazri's first month the month before says 'before'; where the phone only holds less than there is, it says
       'notHere', and the arrow stays, so that it can be asked for. */
    if (m.state !== 'loading' && v.ym <= m.first && H().month(cacheOf(ctx), monthStep(v.ym, -1), ctx.now()).state === 'before') {
      beforeWhy = tt('hzFirstNight', [U().monthName(m.first)]);
    }
    return U().bar({ title: U().monthName(v.ym),
      before: { act: 'hzPrev', label: tt('hzMonthBefore'), why: beforeWhy },
      after: { act: 'hzNext', label: tt('hzMonthAfter'), why: v.ym >= currentMonth(ctx) ? tt('hzThisMonth') : null } });
  }

  function lateHtml(month) {
    return K().group({ head: tt('hzLateN', [month.late.length]), rows: month.late.map(function (l) {
      return K().row({ act: 'hzLate', args: l.crewId + '|' + l.date, title: l.name, chevron: true,
        sub: tt('hzLateSub', [U().dayShort(l.date), U().markWord(l.mark), l.byName]) });
    }) });
  }

  function toSettleHtml(month) {
    return K().group({ head: tt('hzToSettle'), rows: month.open.map(function (x) {
      return K().row({ act: 'hzNight', args: x.date, title: H().nightName(x.date), right: { text: x.n, tone: 'amber' }, chevron: true });
    }) });
  }

  function legendHtml(month) {
    var spans = MARKS.map(function (m) {
      return '<span><i class="hz-key hz-c-' + m + '"></i><b>' + esc(tt(LETTER_WORD[m])) + '</b>' + esc(U().markWord(m)) + '</span>';
    });
    spans.push('<span><i class="hz-key hz-c-settle"></i>' + esc(U().markWord('settle')) + '</span>');
    if (month.nr) spans.push('<span><i class="hz-key hz-c-nr"></i>' + esc(tt('shNotRecorded')) + '</span>');
    return '<div class="hz-legend">' + spans.join('') + '</div>';
  }

  function headHtml(n) {
    var nums = '', i;
    for (i = 1; i <= n; i++) nums += '<span>' + i + '</span>';
    return '<div class="hz-head" aria-hidden="true"><div class="hz-head-r"><span class="hz-head-n">' + esc(tt('hzName')) + '</span><span class="hz-tot">' +
      MARKS.map(function (m) { return '<span>' + esc(tt(LETTER_WORD[m])) + '</span>'; }).join('') +
      '</span></div><div class="hz-scale">' + nums + '</div></div>';
  }

  function personRow(p) {
    var t = p.totals, role = roleWord(p.role);
    var marks = p.nights.map(function (x) { return x.open ? 'settle' : x.s; });
    return '<button type="button" class="hz-mrow" data-act="hzPm" data-args="' + esc(p.crewId) + '" aria-label="' +
      esc(tt('hzRowAria', [p.name, role, t.duty, t.off, t.leave, t.absent])) + '">' +
      '<span class="hz-mtop"><span class="hz-mname"><b>' + esc(p.name) + '</b><span>' + esc(role + (p.reg ? ' · ' + p.reg : '')) + '</span></span><span class="hz-tot">' +
      MARKS.map(function (m) {
        var cls = !t[m] ? ' class="hz-z"' : m === 'absent' ? ' class="hz-ab"' : '';
        return '<b' + cls + '>' + t[m] + '</b>';
      }).join('') + '</span></span>' +
      '<span class="hz-strip" aria-hidden="true" style="' + stripStyle(marks) + '"></span></button>';
  }

  function rowsHtml(v, month) {
    var q = v.q.trim().toLowerCase();
    var list = month.people.filter(function (p) {
      return (v.who === 'all' || p.role === v.who) && (!q || p.name.toLowerCase().indexOf(q) >= 0);
    });
    if (!list.length) return '<div class="k-group hz-mlist">' + K().row({ title: tt('shNothing', [v.q.trim()]) }) + '</div>';
    var shown = list.slice(0, v.limit);
    var more = list.length - shown.length;
    return '<div class="k-group hz-mlist">' + shown.map(personRow).join('') + '</div>' +
      (more > 0 ? K().button({ label: tt('shMore', [more]), kind: 'plain', act: 'hzMore' }) : '');
  }

  /* why Download may not be pressed: a salary file made from a stale copy could pay somebody wrongly (D23) */
  function held(ctx, v) {
    if (offline()) return tt('shOffline');
    return ctx.arriving(v.again) ? tt('hzWaitArrive') : '';
  }

  function monthHtml(ctx, v, m) {
    var drivers = m.people.filter(function (p) { return p.role === 'driver'; }).length;
    var why = held(ctx, v);
    var dl = K().row({ act: 'hzDl', icon: { name: 'doc', tone: 'grey' }, title: tt('hzDownload'), sub: tt('hzDownloadSub', [U().monthName(m.ym), m.people.length]) });
    var out = '';
    if (ctx.can('hazriClose') && m.closed && m.late.length) out += lateHtml(m);
    if (m.open.length) out += toSettleHtml(m);
    return out + legendHtml(m) +
      '<p class="hz-counts">' + esc(tt('hzTotals', [count(m.totals.duty), count(m.totals.leave), count(m.totals.absent), count(m.totals.off)])) + '</p>' +
      K().group({ rows: [why ? disabledAs(dl, why) : dl] }) +
      K().search({ id: 'hz-mq', placeholder: tt('hzSearch') }) +
      K().chips({ id: 'hzWho', on: v.who, items: [
        { id: 'all', label: tt('hzAll'), count: m.people.length },
        { id: 'driver', label: tt('hzDrivers'), count: drivers },
        { id: 'conductor', label: tt('hzConductors'), count: m.people.length - drivers }] }) +
      headHtml(m.n) + '<div id="hz-rows">' + rowsHtml(v, m) + '</div>';
  }

  /* The footer is the owner's, and says what stands between him and Close (UI §8.1's table). */
  function footHtml(ctx, v, m) {
    if (!ctx.can('hazriClose') || m.closed || (m.state !== 'ok' && m.state !== 'loading')) return '';
    var label = tt('hzClose', [U().monthName(m.ym)]);
    function close(why, words) {
      var html = K().button({ label: words || label, act: 'hzClose', control: 'hazri-close', disabled: !!(why || words) });
      return why ? html.replace('<button type="button"', '<button type="button" data-why="' + esc(why) + '"') : html;
    }
    if (v.closing) return close('', tt('hzClosing'));
    if (m.state === 'loading' || (ctx.arriving(v.again) && !offline())) return close(tt('hzWaitArrive'));
    var n = openCount(m);
    if (n) return K().button({ label: n === 1 ? tt('hzSettleFirstOne') : tt('hzSettleFirst', [n]), act: 'hzSettle', control: 'hazri-close' });
    if (!m.ended) {
      var next = monthStep(m.ym, 1) + '-01';
      return close(tt('hzMonthNotEnded', { t: (H().END_HOUR < 10 ? '0' : '') + H().END_HOUR + ':00', 0: U().dayShort(next) }));
    }
    return close(offline() ? tt('shOffline') : '');
  }

  /* The body and the footer as they are now. A month this phone does not hold is asked for once, with a signal. */
  function view(ctx, v, h) {
    var m = H().month(cacheOf(ctx), v.ym, ctx.now());
    var top = barHtml(ctx, v, m), note = U().note(ctx, v.again), mid;
    if (m.state === 'ok' || m.state === 'loading') {
      top += U().stateLine(m.closed
        ? { icon: 'check', ok: true, text: tt('hzClosedBy', [dayLong(m.closed.at), m.closed.byName]) }
        : { text: tt('hzOpen') });
    }
    if (m.state === 'loading' || (!m.people.length && m.state === 'ok' && ctx.arriving(v.again))) mid = K().skeleton(6);
    else if (m.state === 'before') mid = U().state('before', { first: m.first });
    else if (m.state === 'notHere') {
      if (!offline() && !v.failed[v.ym]) {
        ask(ctx, v, h, v.ym);
        mid = K().skeleton(6);
      } else mid = U().state('notHere', { what: U().monthName(v.ym) });
    } else mid = monthHtml(ctx, v, m);
    return { body: '<div style="--n:' + m.n + '" data-control="hazri-month">' + top + note + mid + '</div>', foot: footHtml(ctx, v, m), month: m };
  }

  function ask(ctx, v, h, ym) {
    if (v.asked[ym]) return;
    v.asked[ym] = true;
    H().fetchMonth(ctx, ym).then(function (ok) {
      v.asked[ym] = false;
      /* asked once: a month that still is not here after an answer would otherwise be asked for without end */
      v.failed[ym] = true;
      paint(ctx, v, h);
    }, function () { v.asked[ym] = false; v.failed[ym] = true; paint(ctx, v, h); });
  }

  function paint(ctx, v, h) {
    if (v.gone) return;
    var out = view(ctx, v, h);
    v.month = out.month;
    h.renew(out.body);
    var box = h.el.querySelector('#hz-mq');
    if (box && box.value !== v.q) box.value = v.q;
    var act = h.el.querySelector('.k-sheet-act');
    if (act && act.__said !== out.foot) {
      act.__said = out.foot;
      act.innerHTML = out.foot;
      act.style.display = out.foot ? '' : 'none';
    }
  }

  function save(ctx, v) {
    var why = held(ctx, v);
    if (why) { K().toast(why); return; }
    var name = 'hazri-' + v.ym + '.csv';
    var doc = root.document;
    var url = root.URL.createObjectURL(new root.Blob([csv(v.month, { now: ctx.now(), by: (ctx.user && ctx.user.name) || '' })], { type: 'text/csv;charset=utf-8' }));
    var a = doc.createElement('a');
    a.href = url;
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 4000);
    K().toast(tt('hzDownloaded', [name]));
  }

  /* The server is asked, and the month is drawn closed only when it has said yes (D24). */
  function closeMonth(ctx, v, h) {
    var m = v.month, ym = v.ym, name = U().monthName(ym);
    K().dialog({ title: tt('hzCloseQ', [name]), body: tt('hzCloseBody', [m.people.length, m.n, name]), ok: tt('hzCloseOk'), cancel: tt('hzNotNow') }).then(function (yes) {
      if (!yes || v.closing || !ctx.can('hazriClose')) return;
      v.closing = true;
      paint(ctx, v, h);
      var done = function (r) {
        v.closing = false;
        /* another phone's late answer: the night with the item is on the server and not here yet, so it is fetched, and
           the footer then says what blocks Close */
        if (r && r.why === 'items_open' && root.Sync && root.Sync.tick) root.Sync.tick();
        paint(ctx, v, h);
        if (r && r.ok) {
          K().toast(tt('hzClosed', [name]));
          var title = h.el.querySelector('.k-sheet-title');
          if (title) title.focus({ preventScroll: true });
          ctx.redraw();
        } else K().toast(tt('shNotSaved'));
      };
      H().close(ctx, ym).then(done, function () { done(null); });
    });
  }

  function wire(ctx, v, h) {
    var el = h.el, K1 = K();
    v.gone = false;
    v.again = function () { paint(ctx, v, h); };
    function step(act, by) {
      v.ym = monthStep(v.ym, by);
      v.args.ym = v.ym;
      v.limit = PAGE_ROWS;
      paint(ctx, v, h);
      var back = el.querySelector('[data-act="' + act + '"]');
      if (back) back.focus({ preventScroll: true });
    }
    K1.on(el, 'hzPrev', function () { step('hzPrev', -1); });
    K1.on(el, 'hzNext', function () { step('hzNext', 1); });
    K1.on(el, 'hzWho', function (b) { v.who = String(b.args); v.limit = PAGE_ROWS; paint(ctx, v, h); });
    K1.on(el, 'hzMore', function () { v.limit += PAGE_ROWS; paint(ctx, v, h); });
    K1.on(el, 'hzPm', function (b) { ctx.open('hazriPersonMonth', { crewId: String(b.args), ym: v.ym }, b); });
    K1.on(el, 'hzNight', function (b) { ctx.open('hazriNight', { date: String(b.args) }, b); });
    K1.on(el, 'hzSettle', function (b) { ctx.open('hazriNight', { date: v.month.open[0].date }, b); });
    K1.on(el, 'hzLate', function (b) {
      var p = String(b.args).split('|');
      ctx.open('hazriPerson', { crewId: p[0], date: p[1], page: true }, b);
    });
    K1.on(el, 'hzDl', function () { save(ctx, v); });
    K1.on(el, 'hzClose', function () { closeMonth(ctx, v, h); });
    v.input = function (e) {
      if (!e.target || e.target.id !== 'hz-mq') return;
      v.q = e.target.value;
      v.limit = PAGE_ROWS;
      /* the list alone: the box that is typed in, and the sticky head over the list, stay as they are */
      var rows = el.querySelector('#hz-rows');
      if (rows) rows.innerHTML = rowsHtml(v, v.month);
    };
    /* one listener for an element however often the desk opens the sheet on it */
    if (!el.__hzInput) el.addEventListener('input', function (e) { el.__hzInput(e); });
    el.__hzInput = v.input;
  }

  function spec(args, ctx) {
    args = args || {};
    var page = !!args.page;
    if (!ctx.can('hazri')) return { name: 'hazriMonth', title: tt('hzMonthTitle'), detent: 'large', page: page, body: U().state('noOpen') };
    var v = { args: args, ym: args.ym || currentMonth(ctx), q: '', who: 'all', limit: PAGE_ROWS, asked: {}, failed: {}, month: null, closing: false, gone: false };
    var h0 = null;
    return {
      name: 'hazriMonth', title: tt('hzMonthTitle'), detent: 'large', page: page, body: '',
      actions: ctx.can('hazriClose') ? [''] : undefined,
      onOpen: function (h) {
        h0 = h;
        wire(ctx, v, h);
        paint(ctx, v, h);
        /* a store this phone has not read yet is read, and the month drawn over the skeleton */
        var cache = root.S && root.S.cache;
        if (cache && !H().STORES.every(function (s) { return cache[s]; })) {
          ctx.load(H().STORES).then(function () { paint(ctx, v, h); }, function () {
            h.renew(U().state('loadError', { act: 'hzRetry', what: tt('hzTitle') }));
            K().on(h.el, 'hzRetry', function () { ctx.load(H().STORES).then(function () { paint(ctx, v, h); }, function () {}); });
          });
        }
      },
      fresh: function () { if (h0) paint(ctx, v, h0); },
      onClose: function () { v.gone = true; }
    };
  }

  /* ===== the row on People (UI §4.3) ======================================================================== */

  function peopleRight(ctx) {
    var cur = currentMonth(ctx);
    var n = H().open(cacheOf(ctx), ctx.now()).nights.reduce(function (sum, x) { return x.date.slice(0, 7) === cur ? sum + x.n : sum; }, 0);
    return n ? { text: n === 1 ? tt('hzOneToSettle') : tt('hzNToSettle', [n]), tone: 'amber' } : '';
  }

  if (root.App) {
    root.App.defineSheet('hazriMonth', spec, { hazri: { id: 'hazri-month', where: 'sheet:hazriMonth' }, hazriClose: { id: 'hazri-close', where: 'sheet:hazriMonth' } });
    root.App.slot('peopleTop', {
      cap: 'hazri', sheet: 'hazriMonth', icon: 'calendar', order: 5, control: 'hazri-month',
      title: function () { return tt('hzMonthTitle'); },
      sub: function (ctx) { return U().monthName(currentMonth(ctx)); },
      right: peopleRight,
      args: function (ctx) { return { ym: currentMonth(ctx) }; }
    });
  }

  var api = { stripStyle: stripStyle, csv: csv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
}(typeof window !== 'undefined' ? window : globalThis));
