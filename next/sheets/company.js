/* Saathi Next -- by company: what each company's buses cost in repairs, fuel and AdBlue. Plain script, ES5; global NextCompany.
 * Styles: next/sheets/company.css (prefix co-). Words: prefix co. Test: test_next_s9.js.
 * Spec: docs/v2/plan/saathi-next-owner-yes-ux.md C1 and saathi-next-owner-yes-ui.md section 5 (slice S9).
 *
 * WHAT IS HERE. Three sheets and two slot entries, registered through the seams in next/app.js:
 *   byCompany    one row per company for Money's period                    cap viewCompanyBilling  (slot moneyMore)
 *   companyBill  one company: its buses, their job cards, "Copy bill"      cap viewCompanyBilling
 *   busCompany   set a bus's company                                       cap addBus              (slot busTop)
 *
 * THE BASIS IS REPAIRS + FUEL + ADBLUE (owner's answer, 7 Dec; UX C1 had repairs only): parts + labour + outside work,
 * plus the fuel fills and the AdBlue (DEF) fills of the company's buses in the period, each as its own line with litres
 * and rupees. Never trip cash. The repair figures are NextMoney.totals(...).perBus, the same pass Money draws, so this
 * screen cannot disagree with Money about a bus; fuel and AdBlue are read from the same two stores ('fuel', 'def') with
 * Cost.forBus's window and rules (a fill that cannot be placed in time, or has no rupee or litre figure, is left out
 * AND makes the line unread). A bus with any unread part (repairs, fuel or AdBlue) makes its company's total WITHHELD:
 * a smaller number is never presented as a company's bill (Money's own rule, money.js:17-19).
 *
 * WHERE THE LOGIC IS. grouping, billing, cardsOf, billText, doSaveCompany are plain functions of data, so
 * test_next_s9.js drives them in node with no DOM; the sheet functions read the form, call one of those and say what happened.
 * Ported from v1 companyBillText (app.js:7638-7647), now per period instead of lifetime. v2/ is not edited. */
var NextCompany = (function (root) {
  'use strict';

  W.register({
    coRow: { en: 'Company', hi: 'कंपनी' },
    coNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },
    coBy: { en: 'By company', hi: 'कंपनी के हिसाब से' },
    coSub: { en: '{0} buses · {1} of all bills', hi: '{0} बसें · कुल बिल का {1}' },
    coSub1: { en: '1 bus · {0} of all bills', hi: '1 बस · कुल बिल का {0}' },
    coShareLt1: { en: '<1%', hi: '1% से कम' },
    coBuses: { en: '{0} buses', hi: '{0} बसें' },
    coBus1: { en: '1 bus', hi: '1 बस' },
    coWithheld: { en: 'Not totalled', hi: 'जोड़ नहीं हुआ' },
    coNone: { en: 'No company recorded ({0} buses)', hi: 'कंपनी दर्ज नहीं ({0} बसें)' },
    coNone1: { en: 'No company recorded (1 bus)', hi: 'कंपनी दर्ज नहीं (1 बस)' },
    coNoneTitle: { en: 'No company recorded', hi: 'कंपनी दर्ज नहीं' },
    coCouldNot: { en: '{0} buses could not be totalled', hi: '{0} बसों का जोड़ नहीं हो सका' },
    coCouldNot1: { en: '1 bus could not be totalled', hi: '1 बस का जोड़ नहीं हो सका' },
    coFoot: { en: 'Repairs (parts, labour, outside work), fuel and AdBlue · updated {0}', hi: 'मरम्मत (पुर्ज़े, मज़दूरी, बाहर का काम), ईंधन और AdBlue · {0} अपडेट' },
    coEmpty: { en: 'No costs in this period', hi: 'इस अवधि में कोई ख़र्च नहीं' },
    coCosts: { en: 'repair costs', hi: 'मरम्मत का ख़र्च' },
    coJobSub: { en: '{0} · {1}', hi: '{0} · {1}' },
    coParts: { en: 'parts {0}', hi: 'पुर्ज़े {0}' },
    coLabour: { en: 'labour {0}', hi: 'मज़दूरी {0}' },
    coOutside: { en: 'outside {0}', hi: 'बाहर {0}' },
    coBusTotal: { en: 'Bus total', hi: 'बस का जोड़' },
    coTotal: { en: 'Total', hi: 'कुल' },
    coNoRepairs: { en: '{0} buses had no costs', hi: '{0} बसों का कोई ख़र्च नहीं' },
    coNoRepairs1: { en: '1 bus had no costs', hi: '1 बस का कोई ख़र्च नहीं' },
    coFuel: { en: 'Fuel', hi: 'ईंधन' },
    coDef: { en: 'AdBlue', hi: 'AdBlue' },
    coLitres: { en: '{0} L', hi: '{0} ली' },
    coCopy: { en: 'Copy bill', hi: 'बिल कॉपी करें' },
    coCopied: { en: 'Copied', hi: 'कॉपी हो गया' },
    coCopiedToast: { en: 'Bill copied. Paste it in WhatsApp.', hi: 'बिल कॉपी हुआ। WhatsApp में पेस्ट करें।' },
    coSelect: { en: 'Select it all and copy.', hi: 'सब चुनकर कॉपी करें।' },
    coSave: { en: 'Save the company', hi: 'कंपनी सहेजें' },
    coNoChange: { en: 'No change yet', hi: 'अभी कोई बदलाव नहीं' },
    coSavedAs: { en: 'Saved as {0}', hi: '{0} के रूप में सहेजा' },
    coSaved: { en: 'Company saved', hi: 'कंपनी सहेजी गई' },
    /* words the UI table does not give: the period names, one more card line, the sheets' own states */
    coMonth: { en: '{0} {1}', hi: '{0} {1}' },
    coLast3: { en: 'Last 3 months', hi: 'पिछले 3 माह' },
    coYear: { en: 'This year', hi: 'इस साल' },
    coOther: { en: 'Outside work not on a job card', hi: 'बिना जॉब कार्ड का बाहर का काम' },
    coNoCards: { en: 'No job cards in this period', hi: 'इस अवधि में कोई जॉब कार्ड नहीं' },
    coGone: { en: 'This company is not on the register any more', hi: 'यह कंपनी अब रजिस्टर में नहीं है' },
    coGoneBus: { en: 'This bus is not on the register any more', hi: 'यह बस अब रजिस्टर में नहीं है' },
    coCompanyField: { en: 'Company', hi: 'कंपनी' }
  });

  /* The sheet labels the adoption screen reads (D9): one word per sheet, `adPl_{name}`. */
  W.register({
    adPl_byCompany: { en: 'By company', hi: 'कंपनी के हिसाब से' },
    adPl_companyBill: { en: 'Company bill', hi: 'कंपनी का बिल' },
    adPl_busCompany: { en: 'Company', hi: 'कंपनी' }
  });

  var DAY = 86400000;
  var REPAIR = ['parts', 'labour', 'outside'];
  var CARD_CAP = 60;
  /* The bill goes outside the garage (D6), so its words are fixed English, not W. */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /* ===== small helpers ===================================================================================== */

  function Kt() { return root.Kit; }
  function esc(s) { return Kt().esc(s); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function list(v) { return Array.isArray(v) ? v : null; }
  function spaced(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function T() { return root.NextToday && root.NextToday.util; }
  function rup(v) { return isNum(v) && root.fmt ? root.fmt.rupees(v) : '-'; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  /* ===== grouping (UI 5.1) ================================================================================= */

  /* "Maruti  Travels " and "maruti travels" are one company. */
  function keyOf(name) { return spaced(name).toLowerCase(); }

  /* Companies in the order of the earliest-created bus of each; the label is the spelling on that bus. A bus with no
     createdAt is later than any with one, and ties keep register order, so the label does not flip between draws.
     -> { list: [{ key, label, buses: [bus] }], none: [bus] } */
  function grouping(buses) {
    var rows = [], i;
    for (i = 0; i < (buses || []).length; i++) if (live(buses[i])) rows.push({ b: buses[i], i: i });
    rows.sort(function (a, b) {
      var x = isNum(a.b.createdAt) ? a.b.createdAt : Infinity, y = isNum(b.b.createdAt) ? b.b.createdAt : Infinity;
      return x === y ? a.i - b.i : (x < y ? -1 : 1);
    });
    var by = {}, out = [], none = [];
    rows.forEach(function (r) {
      var k = keyOf(r.b.company);
      if (k === '') { none.push(r.b); return; }
      var g = by[k];
      if (!g) { g = by[k] = { key: k, label: spaced(r.b.company), buses: [] }; out.push(g); }
      g.buses.push(r.b);
    });
    return { list: out, none: none };
  }

  /* A bus's repair figure out of Cost.forBus's result: parts + labour + outside, withheld unless all three were read
     and nothing was left out of them. (The whole-bus `complete` also covers fuel and trip cash, which this basis ignores:
     a bus whose fuel is unread still has a true repair bill.) */
  function repairOf(cost) {
    if (!cost || !list(cost.parts)) return { total: null, complete: false };
    var sum = 0, i, j, p;
    for (i = 0; i < REPAIR.length; i++) {
      p = null;
      for (j = 0; j < cost.parts.length; j++) if (cost.parts[j] && cost.parts[j].id === REPAIR[i]) p = cost.parts[j];
      if (!p || !isNum(p.value) || (list(p.left) && p.left.length)) return { total: null, complete: false };
      sum += p.value;
    }
    return { total: sum, complete: true };
  }

  /* One fuel-like store's fills for one bus in the window, Cost.forBus's way: the window is [to - days*DAY, to] with
     days = max((to-from)/DAY, 1/86400) (Money's daysOf); a fill whose time is not a number cannot be placed and makes the
     line unread, as does a fill with no rupee figure or no litres (a bill line shows both, so both must be real). A
     store that is not an array is unread. -> { litres, cost, n, complete } with cost and litres null when not complete. */
  function fillsOf(rows, busId, win) {
    if (!list(rows)) return { litres: null, cost: null, n: 0, complete: false };
    var days = Math.max((win.to - win.from) / DAY, 1 / 86400), lo = win.to - days * DAY, hi = win.to;
    var lit = 0, sum = 0, n = 0, ok = true;
    rows.forEach(function (r) {
      if (!live(r) || r.busId == null || String(r.busId) !== String(busId)) return;
      if (isNum(r.at) && (r.at < lo || r.at > hi)) return;
      if (!isNum(r.at) || !isNum(r.cost) || !isNum(r.litres)) { ok = false; return; }
      sum += r.cost; lit += r.litres; n++;
    });
    return ok ? { litres: lit, cost: Math.round(sum), n: n, complete: true } : { litres: null, cost: null, n: n, complete: false };
  }

  function percent(part, whole) {
    if (!(whole > 0) || !(part > 0)) return 0;
    var p = part / whole * 100;
    return p < 1 ? -1 : Math.round(p);   /* -1 stands for "<1%" */
  }

  /* The whole byCompany answer for a period, on the cache. Pure over its arguments. `Money` is NextMoney.
     -> { period, win, missing, rows: [company rows, ranked], none, incomplete, fleet, any } */
  function billing(cache, period, now, Money) {
    var m = Money.totals(cache || {}, period, now);
    var out = { period: m.period, win: m.win, missing: m.missing || [], rows: [], none: null, incomplete: 0, fleet: 0, any: false, withheld: 0 };
    if (out.missing.length) return out;
    var cost = {}, i;
    m.perBus.forEach(function (r) {
      var rp = repairOf(r.cost), f = fillsOf(cache.fuel, r.busId, m.win), d = fillsOf(cache.def, r.busId, m.win);
      var ok = rp.complete && f.complete && d.complete;
      cost[r.busId] = { repair: rp.total, fuel: f, def: d, complete: ok, total: ok ? rp.total + f.cost + d.cost : null };
    });
    var G = grouping(list(cache.buses) || []);
    function make(label, key, buses) {
      var g = { key: key, label: label, n: buses.length, total: 0, complete: true, buses: [] };
      buses.forEach(function (b) {
        var c = cost[b.id] || { repair: null, fuel: fillsOf(null), def: fillsOf(null), total: null, complete: false };
        g.buses.push({ busId: b.id, reg: String(b.regNo || b.id), total: c.total, complete: c.complete, repair: c.repair, fuel: c.fuel, def: c.def });
        if (!c.complete) { g.complete = false; out.incomplete++; } else g.total += c.total;
      });
      if (!g.complete) { g.total = null; out.withheld++; } else out.fleet += g.total;
      return g;
    }
    G.list.forEach(function (g) { out.rows.push(make(g.label, g.key, g.buses)); });
    if (G.none.length) out.none = make('', '', G.none);
    out.rows.sort(function (a, b) {
      if (a.complete !== b.complete) return a.complete ? -1 : 1;
      return (b.total || 0) - (a.total || 0) || a.label.toLowerCase().localeCompare(b.label.toLowerCase());
    });
    out.rows.concat(out.none ? [out.none] : []).forEach(function (g) {
      g.share = g.complete ? percent(g.total, out.fleet) : null;
    });
    out.any = out.fleet > 0 || out.withheld > 0;
    return out;
  }

  /* ===== a company's job cards in the period ================================================================ */

  function cardDay(j) {
    if (typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate)) return j.jobDate.slice(0, 10);
    var t = isNum(j.enterAt) ? j.enterAt : (isNum(j.createdAt) ? j.createdAt : null);
    return t === null ? null : ymd(t);
  }

  /* The cards of one bus inside the window, the same test Cost.forBus uses (the garage's date, jobDate first), oldest
     first, each with Cost.forCard's parts, labour and outside. `buckets` and `garage` come from NextToday.util. */
  function cardsOf(cache, buckets, garage, busId, win) {
    var C = root.Cost, lo = ymd(win.from), hi = ymd(win.to), out = [];
    (list(cache.jobcards) || []).forEach(function (j) {
      if (!live(j) || String(j.busId) !== String(busId)) return;
      var day = cardDay(j);
      if (day === null || day < lo || day > hi) return;
      var led = buckets && buckets.ledger ? (buckets.ledger[busId] || []) : [];
      var c = null;
      try { c = C.forCard(j, { ledger: led, garage: garage }); } catch (e) { c = null; }
      var v = {};
      REPAIR.forEach(function (id) {
        var p = c && list(c.parts) ? c.parts.filter(function (x) { return x.id === id; })[0] : null;
        v[id] = p && isNum(p.value) ? p.value : null;
      });
      out.push({ id: j.id, day: day, at: j.jobDate || '', problem: spaced(j.problem) || '-', parts: v.parts, labour: v.labour, outside: v.outside,
        total: c && c.complete === true && isNum(c.total) ? c.total : null });
    });
    out.sort(function (a, b) { return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
    return out;
  }

  /* One company's bill on the cache: its buses with their totals and cards. `key` '' is the no-company group. */
  function bill(cache, period, now, key, Money) {
    var b = billing(cache, period, now, Money);
    if (b.missing.length) return { missing: b.missing };
    var g = key === '' || key == null ? b.none : b.rows.filter(function (r) { return r.key === key; })[0];
    if (!g) return { gone: true, win: b.win, period: b.period };
    var u = T(), buckets = u.bucketByBus(cache), garage = u.garageOf(cache);
    var buses = g.buses.map(function (x) {
      var cards = cardsOf(cache, buckets, garage, x.busId, b.win);
      var sum = 0, allOk = true;
      cards.forEach(function (c) { if (c.total === null) allOk = false; else sum += c.total; });
      /* outside work on a rotable sent out or returned has no card; when every card is totalled the rest is that */
      var other = x.complete && allOk && x.repair - sum > 0 ? x.repair - sum : 0;
      return { busId: x.busId, reg: x.reg, total: x.total, complete: x.complete, repair: x.repair, fuel: x.fuel, def: x.def, cards: cards, other: other };
    });
    buses.sort(function (a, c) { return a.reg.localeCompare(c.reg); });
    return { group: g, buses: buses, win: b.win, period: b.period };
  }

  /* ===== the bill text (UI 5.5): English, ASCII apart from the rupee sign =================================== */

  /* what a person typed into a bill: printable ASCII, the rupee sign and Devanagari only (no symbols, bullets or
     emoji), one line, so the text keeps to its promise */
  function clean(s) {
    return spaced(String(s == null ? '' : s).replace(/[^\x20-\x7E\u20B9\u0900-\u097F]/g, ' '));
  }
  function cut(s, n) { s = clean(s); return s.length > n ? s.slice(0, n) + '...' : s; }
  function dateText(ms, withYear) {
    var d = new Date(ms);
    return d.getDate() + ' ' + MON[d.getMonth()] + (withYear ? ' ' + d.getFullYear() : '');
  }
  function dayText(day, withYear) {   /* 'YYYY-MM-DD', in the bill's English; on the screen a day is screenDay()'s */
    var p = day.split('-');
    return pad2(Number(p[2])) + ' ' + MON[Number(p[1]) - 1] + (withYear ? ' ' + p[0] : '');
  }
  function litresText(l) { return (Math.round(l * 10) / 10) + ' L'; }
  function periodEnglish(period, win) {
    if (period === 'last' || period === 'this') { var d = new Date(win.from); return MONTH[d.getMonth()] + ' ' + d.getFullYear(); }
    return period === 'm3' ? 'Last 3 months' : 'This year';
  }

  /* o: { biz, company, period, win, buses } with `buses` as bill() gives them. Only a company with every bus totalled
     gets a text: the caller checks, and this refuses too. */
  function billText(o) {
    var cross = new Date(o.win.from).getFullYear() !== new Date(o.win.to).getFullYear();
    var lines = [], biz = clean(o.biz);
    if (biz) lines.push(biz);
    lines.push('Bill for ' + clean(o.company));
    lines.push(periodEnglish(o.period, o.win) + ': ' + dateText(o.win.from, true) + ' to ' + dateText(o.win.to, true));
    var grand = 0, nBus = 0, nCards = 0, ok = true, tr = 0, tf = 0, td = 0, anyFill = false;
    o.buses.forEach(function (b) {
      if (!b.complete) { ok = false; return; }
      if (!b.cards.length && !(b.total > 0)) return;
      lines.push('');
      lines.push(clean(b.reg));
      b.cards.forEach(function (c) {
        lines.push('- ' + dayText(c.day, cross) + ' ' + cut(c.problem, 60) + ': ' + (c.total === null ? 'not totalled' : rup(c.total)));
        nCards++;
      });
      if (b.other > 0) lines.push('- Outside work not on a job card: ' + rup(b.other));
      var fills = (b.fuel && b.fuel.n > 0) || (b.def && b.def.n > 0);
      if (fills) lines.push('Repairs: ' + rup(b.repair));
      if (b.fuel && b.fuel.n > 0) lines.push('Fuel: ' + litresText(b.fuel.litres) + ', ' + rup(b.fuel.cost));
      if (b.def && b.def.n > 0) lines.push('AdBlue: ' + litresText(b.def.litres) + ', ' + rup(b.def.cost));
      lines.push('Bus total: ' + rup(b.total));
      grand += b.total; nBus++; tr += b.repair || 0;
      tf += b.fuel ? b.fuel.cost || 0 : 0; td += b.def ? b.def.cost || 0 : 0;
      if (fills) anyFill = true;
    });
    if (!ok) return null;
    lines.push('');
    if (anyFill) lines.push('Repairs ' + rup(tr) + ', fuel ' + rup(tf) + ', AdBlue ' + rup(td));
    lines.push('Total: ' + rup(grand) + ' for ' + nBus + ' bus' + (nBus === 1 ? '' : 'es') + ', ' + nCards + ' job card' + (nCards === 1 ? '' : 's'));
    return lines.join('\n');
  }

  /* ===== setting a company (UI 5.6) ========================================================================= */

  function distinctLabels(buses) {
    return grouping(buses).list.map(function (g) { return g.label; }).sort(function (a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); });
  }

  /* The spelling to write: an existing label when the typed one differs from it only in case or spacing. */
  function spellingFor(buses, typed) {
    var k = keyOf(typed), t = spaced(typed);
    if (k === '') return { value: '', existing: null };
    var g = grouping(buses).list.filter(function (x) { return x.key === k; })[0];
    return g ? { value: g.label, existing: g.label !== t ? g.label : null } : { value: t, existing: null };
  }

  /* Re-reads the bus from IndexedDB, not the cache, and changes `company` only: the server merges the field alone. */
  function doSaveCompany(ctx, o) {
    var D = root.DB;
    var sp = spellingFor(ctx.rows('buses'), o.value);
    return Promise.resolve(D.get('buses', o.busId)).then(function (row) {
      if (!row) throw new Error('no bus');
      row.company = sp.value;
      row.updatedAt = ctx.now();
      return ctx.write('buses', row).then(function () { return { ok: true, value: sp.value, existing: sp.existing }; });
    });
  }

  /* ===== period names ======================================================================================= */

  function periodName(period, win) {
    if (period === 'm3') return W.t('coLast3');
    if (period === 'year') return W.t('coYear');
    var mon = Kt().month(win.from);
    return mon ? W.t('coMonth', [mon, new Date(win.from).getFullYear()]) : '';
  }

  /* ===== sheets ============================================================================================= */

  function lockedSpec(name, title) {
    return { name: name, title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }
  function Money() { return root.NextMoney; }
  function busesOf(ctx) { return ctx.rows('buses').filter(live); }
  function countAct(name) {
    try { if (root.App && typeof root.App.count === 'function') root.App.count(name); } catch (e) { /* counting never blocks a copy */ }
  }
  function nBuses(n) { return n === 1 ? W.t('coBus1') : W.t('coBuses', [n]); }
  function wrapSub(text) { return { html: '<span class="sh-wrap">' + esc(text) + '</span>' }; }

  function loadIfMissing(h, ctx, missing, redraw) {
    if (!missing.length || typeof ctx.load !== 'function') return;
    Promise.resolve(ctx.load(Money().STORES)).then(function () { redraw(); }, function () { /* the skeleton stays; closing and reopening asks again */ });
  }

  function byCompanySpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('viewCompanyBilling')) return lockedSpec('byCompany', W.t('coBy'));
    var M = Money(), period = args && args.period || M._state.period, now = ctx.now();
    function draw() {
      /* No company and no total while the first copy of the data is arriving (app.js ctx.arriving; App makes this sheet
         again when it is here): a bill added up from the part that has come could be copied and sent. */
      var b = billing(cacheNow(), period, ctx.now(), M), coming = ctx.arriving ? ctx.arriving() : '';
      if (b.missing.length || coming) return { b: b, html: K.skeleton(3) };
      if (!b.any && !b.none) return { b: b, html: K.empty({ icon: 'receipt', title: W.t('coEmpty') }) };
      var rows = [];
      b.rows.forEach(function (g) {
        var sub = g.complete ? (g.n === 1 ? W.t('coSub1', [shareText(g.share)]) : W.t('coSub', [g.n, shareText(g.share)])) : nBuses(g.n);
        rows.push(K.row({
          act: 'coOpen', args: { key: g.key, period: period }, control: 'company-open', icon: { name: 'receipt', tone: 'grey' },
          title: g.label, sub: wrapSub(sub), right: g.complete ? { text: rup(g.total) } : { text: W.t('coWithheld'), tone: 'grey' }, chevron: true
        }));
      });
      if (b.none) {
        rows.push(K.row({
          act: 'coOpen', args: { key: '', period: period }, control: 'company-open', icon: { name: 'receipt', tone: 'grey' },
          title: b.none.n === 1 ? W.t('coNone1') : W.t('coNone', [b.none.n]),
          right: b.none.complete ? { text: rup(b.none.total) } : { text: W.t('coWithheld'), tone: 'grey' }, chevron: true
        }));
      }
      var u = T(), at = u && u.lastSyncAt ? u.lastSyncAt() : null;
      var html = K.group({ rows: rows });
      if (b.incomplete) {
        html += K.group({ rows: [K.row({ icon: { name: 'warning', tone: 'amber' }, title: b.incomplete === 1 ? W.t('coCouldNot1') : W.t('coCouldNot', [b.incomplete]) })] });
      }
      html += '<p class="k-foot">' + esc(W.t('coFoot', [at ? K.ago(at, ctx.now()) : W.t('justNow')])) + '</p>';
      return { b: b, html: html };
    }
    var first = draw();
    return {
      name: 'byCompany', title: W.t('coBy'), sub: periodName(first.b.period, first.b.win), detent: 'large', body: first.html,
      onOpen: function (h) {
        K.on(h.el, 'coOpen', function (x) { var a = x.args || {}; ctx.open('companyBill', { key: a.key, period: a.period }, x); });
        loadIfMissing(h, ctx, first.b.missing, function () { h.update(draw().html); });
      }
    };
  }

  function shareText(p) { return p === -1 ? W.t('coShareLt1') : p + '%'; }

  /* 'YYYY-MM-DD' as every other screen writes a day, in the language of the app: "3 दिस॰ 2026". This sheet drew the days of
     the bill's English text, so in Hindi it said "03 Dec 2026" (review, 22 Dec 2026). */
  function screenDay(day) {
    var p = day.split('-');
    return Kt().day(new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])), true);
  }

  function companyBillSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('viewCompanyBilling')) return lockedSpec('companyBill', W.t('coBy'));
    var M = Money(), period = args && args.period || M._state.period;
    var key = args && args.key != null ? String(args.key) : '';
    var st = { text: null, fallback: false };
    function load() { return bill(cacheNow(), period, ctx.now(), key, M); }
    var d = load();
    function title(x) { return x.group && x.group.label ? x.group.label : W.t('coNoneTitle'); }
    function body(x) {
      if (x.missing) return K.skeleton(3);
      if (x.gone) return K.empty({ icon: 'receipt', title: W.t('coGone') });
      var html = '', grand = 0, idle = 0;
      x.buses.forEach(function (b) {
        if (!b.cards.length && !(b.total > 0) && b.complete) { idle++; return; }
        var rows = b.cards.map(function (c) {
          var bits = [];
          [['parts', 'coParts'], ['labour', 'coLabour'], ['outside', 'coOutside']].forEach(function (p) { if (isNum(c[p[0]]) && c[p[0]] !== 0) bits.push(W.t(p[1], [rup(c[p[0]])])); });
          return K.row({
            act: 'coCard', args: String(c.id), title: c.problem, sub: wrapSub(W.t('coJobSub', [screenDay(c.day), bits.join(' · ')])),
            right: c.total === null ? { text: W.t('coWithheld'), tone: 'grey' } : { text: rup(c.total) }, chevron: true
          });
        });
        if (b.other > 0) rows.push(K.row({ title: W.t('coOther'), right: { text: rup(b.other) } }));
        [['fuel', 'coFuel'], ['def', 'coDef']].forEach(function (p) {
          var f = b[p[0]];
          if (!f || (f.n === 0 && f.complete)) return;
          rows.push(K.row({
            title: W.t(p[1]), sub: f.complete ? W.t('coLitres', [litresText(f.litres).replace(/ L$/, '')]) : undefined,
            right: f.complete ? { text: rup(f.cost) } : { text: W.t('coWithheld'), tone: 'grey' }
          }));
        });
        rows.push(K.row({
          title: { html: '<span class="co-strong">' + esc(W.t('coBusTotal')) + '</span>' },
          right: b.complete ? { html: '<span class="co-strong">' + esc(rup(b.total)) + '</span>' } : { text: W.t('coWithheld'), tone: 'grey' }
        }));
        html += K.group({ head: b.reg, rows: rows });
        if (b.complete) grand += b.total;
      });
      if (idle) html += K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(idle === 1 ? W.t('coNoRepairs1') : W.t('coNoRepairs', [idle])) + '</span>' } })] });
      html += K.group({ rows: [K.row({
        title: { html: '<span class="co-strong">' + esc(W.t('coTotal')) + '</span>' },
        right: x.group.complete ? { html: '<span class="co-strong co-big">' + esc(rup(grand)) + '</span>' } : { text: W.t('coWithheld'), tone: 'grey' }
      })] });
      if (st.fallback && st.text) {
        html += '<div class="k-group"><textarea class="me-text co-text" id="co-text" rows="10" readonly>' + esc(st.text) + '</textarea></div><p class="sh-fact">' + esc(W.t('coSelect')) + '</p>';
      }
      return html;
    }
    /* No copy for the no-company bill or a withheld company: a bill without a true total must not be sent. */
    var canCopy = !!d.group && d.group.complete && key !== '';
    return {
      name: 'companyBill', title: title(d), sub: d.win ? periodName(period, d.win) : '', detent: 'large', body: body(d),
      actions: canCopy ? [K.button({ label: W.t('coCopy'), icon: 'doc', act: 'coCopy', control: 'company-copy' })] : undefined,
      onOpen: function (h) {
        var el = h.el, label = el.querySelector('.k-sheet-act [data-act="coCopy"] span'), timer = null;
        function setLabel(s) { if (label) label.textContent = s; }
        function redraw() { d = load(); h.update(body(d)); }
        K.on(el, 'coCard', function (x) { ctx.open('job', { id: String(x.args) }, x); });
        K.on(el, 'coCopy', function () {
          d = load();
          if (!d.group || !d.group.complete) return;
          var garage = metaGarage(cacheNow().meta);
          var text = billText({ biz: garage, company: d.group.label, period: period, win: d.win, buses: d.buses });
          if (text === null) return;
          var nav = typeof navigator !== 'undefined' ? navigator : {};
          function copied() {
            countAct('companyBill:copy');
            setLabel(W.t('coCopied'));
            K.toast(W.t('coCopiedToast'));
            if (timer) clearTimeout(timer);
            timer = setTimeout(function () { timer = null; setLabel(W.t('coCopy')); }, 2000);
          }
          function clip() {
            var p = nav.clipboard && nav.clipboard.writeText ? nav.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
            Promise.resolve(p).then(copied, function () {
              st.text = text; st.fallback = true; h.update(body(d));
              var ta = el.querySelector('#co-text');
              if (ta) { try { ta.focus(); ta.select(); } catch (e) { /* the person selects it by hand */ } }
            });
          }
          if (typeof nav.share === 'function') {
            Promise.resolve().then(function () { return nav.share({ title: 'Bill: ' + clean(d.group.label), text: text }); }).then(
              function () { countAct('companyBill:copy'); },
              function (e) { if (e && e.name === 'AbortError') return; clip(); });
          } else clip();
        });
        loadIfMissing(h, ctx, d.missing || [], redraw);
      }
    };
  }

  function metaGarage(meta) {
    var m = list(meta) || [], i;
    for (i = 0; i < m.length; i++) if (m[i] && m[i].key === 'garage') return spaced(m[i].biz || m[i].name);
    return '';
  }

  function busCompanySpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('addBus')) return lockedSpec('busCompany', W.t('coRow'));
    var id = args && args.busId, bus = null;
    busesOf(ctx).forEach(function (b) { if (String(b.id) === String(id)) bus = b; });
    if (!bus) return { name: 'busCompany', title: W.t('coRow'), detent: 'medium', body: K.empty({ icon: 'bus', title: W.t('coGoneBus') }) };
    var cur = spaced(bus.company);
    var S2 = root.Sync, pend = null;
    try { pend = S2 && typeof S2.pendingIds === 'function' ? S2.pendingIds('buses') : null; } catch (e) { pend = null; }
    var badge = pend && pend.indexOf(String(bus.id)) >= 0 ? K.badge(W.t('shNotSent'), 'grey') : '';
    var names = distinctLabels(busesOf(ctx));
    var body = badge + K.group({ head: W.t('coCompanyField'), rows: [K.field({ id: 'co-company', label: W.t('coCompanyField'), stack: true, list: 'co-names', maxlength: 60, value: cur })] }) +
      '<datalist id="co-names">' + names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<p class="sh-fact" id="co-fact" hidden></p>';
    return {
      name: 'busCompany', title: W.t('coRow'), sub: String(bus.regNo || bus.id), detent: 'medium', body: body,
      actions: [K.button({ label: W.t('coSave'), act: 'coSave', disabled: true, hint: W.t('coNoChange') })],
      onOpen: function (h) {
        var el = h.el, busy = false;
        function v() { var i = el.querySelector('#co-company'); return i ? i.value : ''; }
        function same() { return spaced(v()) === cur; }
        function paint() {
          var b = el.querySelector('.k-sheet-act [data-act="coSave"]'), hint = el.querySelector('.k-sheet-act .k-hint');
          if (b) b.setAttribute('aria-disabled', same() || busy ? 'true' : 'false');
          if (hint) hint.textContent = busy ? '' : (same() ? W.t('coNoChange') : '');
        }
        el.addEventListener('input', paint);
        K.on(el, 'coSave', function () {
          if (busy || same()) return;
          busy = true; paint();
          var lab = el.querySelector('.k-sheet-act [data-act="coSave"] span');
          if (lab) lab.textContent = W.t('shSaving');
          doSaveCompany(ctx, { busId: bus.id, value: v() }).then(function (r) {
            K.toast(offline() ? W.t('shSavedPhone') : W.t('coSaved'));
            var f = el.querySelector('#co-fact');
            if (r.existing && f) { f.textContent = W.t('coSavedAs', [r.existing]); f.hidden = false; }
            setTimeout(function () { h.close(); refreshBusBehind(ctx, bus.id); }, r.existing ? 1600 : 0);
          }).then(null, function () {
            busy = false;
            if (lab) lab.textContent = W.t('coSave');
            paint(); K.toast(W.t('shNotSaved'));
          });
        });
        paint();
      }
    };
  }

  /* The bus sheet beneath stays open and was drawn before the write: draw it again in place (as busadmin.js does). */
  function refreshBusBehind(ctx, busId) {
    try {
      var K = Kt(), top = K.sheet.top(), reg = root.App && root.App.registry && root.App.registry().sheets;
      if (!top || !reg || !reg.bus || top.el.getAttribute('data-sheet') !== 'bus') return;
      var spec = reg.bus({ id: busId }, ctx);
      if (spec && typeof spec.body === 'string') top.update(spec.body);
    } catch (e) { /* the next open reads the new row */ }
  }

  /* ===== registration ======================================================================================= */

  function busCompanyTitle(ctx, bus) { return W.t('coRow'); }
  function busCompanyRight(ctx, bus) {
    var c = bus && spaced(bus.company);
    return c ? c : { text: W.t('coNotRecorded'), tone: 'grey' };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('byCompany', byCompanySpec, { viewCompanyBilling: { id: 'company-open', where: 'sheet:byCompany' } });
    App.defineSheet('companyBill', companyBillSpec, { viewCompanyBilling: { id: 'company-copy', where: 'sheet:companyBill' } });
    App.defineSheet('busCompany', busCompanySpec, { addBus: { id: 'bus-company', where: 'sheet:busCompany' } });

    App.slot('moneyMore', {
      cap: 'viewCompanyBilling', title: function () { return W.t('coBy'); }, icon: 'receipt', sheet: 'byCompany', order: 10, control: 'money-company',
      args: function () { return { period: root.NextMoney ? root.NextMoney._state.period : 'this' }; }
    });
    App.slot('busTop', {
      cap: 'addBus', title: busCompanyTitle, right: busCompanyRight, icon: 'receipt', sheet: 'busCompany', order: 50, control: 'bus-company',
      args: function (ctx, bus) { return { busId: bus.id }; }
    });
  }

  var api = {
    keyOf: keyOf, grouping: grouping, repairOf: repairOf, percent: percent, billing: billing, cardsOf: cardsOf, bill: bill,
    billText: billText, clean: clean, spellingFor: spellingFor, distinctLabels: distinctLabels, doSaveCompany: doSaveCompany,
    periodName: periodName, metaGarage: metaGarage, fillsOf: fillsOf,
    sheets: { byCompany: byCompanySpec, companyBill: companyBillSpec, busCompany: busCompanySpec }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextCompany = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
