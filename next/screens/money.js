/* Saathi Next -- Money: where the money goes. Plain script, ES5; global NextMoney.
 * Styles: next/screens/owner.css. Test: test_next_owner.js.
 * Spec: saathi-next-ui.md 7.3.3, ux.md "Owner" and juice.md decision 17; the look is docs/v2/plan/juice/owner.html
 * (Money): a period switch, one total with a stacked bar, six category rows, the fleet's cost per km. The rest of the
 * UI spec's section (costliest buses, what is owed, challans, trip cash) follows below it in the same components.
 *
 * ONE SCREEN, TWO PLACES. The owner reaches it as the Money tab. The supervisor has no Money tab (four tabs at most);
 * Fleet draws the same body as its fourth segment: `NextMoney.body(ctx)` and `NextMoney.wire(root, ctx, repaint)` are
 * what both call, so the two cannot differ. Nothing in the body is owner-only: each piece is behind the capability its
 * v2 source gates it on (money, bills, challans), which is what keeps an owner-only item from leaking into the
 * supervisor's copy -- the one owner-only capability of this app, viewAdoption, is a Profile row and is never here.
 *
 * RULES FROM v2/screens/money.js, re-implemented:
 *   - the periods (windowOf): this month, last month, the last 3 months (from the 1st two months back), this year; each
 *     window's `days` is derived from its two ends, never typed, and floored at a second so a window of zero length
 *     does not make Cost.forBus throw;
 *   - the fleet's cost is each bus's Cost.forBus over rows bucketed by bus once (bucketByBus), the six parts summed
 *     independently and the total withheld if they do not reconcile (aggregate); a part any bus could not read is a
 *     dash, never a 0;
 *   - cost per km is Cost.fleetPerKm over only the buses that have BOTH a complete total and a trusted km (Odo.kmOver
 *     over the fills, the job cards and the bus's own odometer: readingsOf, pitOf), so one bus's rupees never divide by
 *     another's km;
 *   - the costliest buses are ranked on a COMPLETE total only (pitOf);
 *   - what is owed is every bill not marked paid; "over 30 days" is oldBills() (duesOf). */
var NextMoney = (function (root) {
  'use strict';

  W.register({
    n4MThis: { en: 'This month', hi: 'इस माह' },
    n4MLabel: { en: 'Running cost · {0}', hi: 'चालू खर्च · {0}' },
    n4MLast3: { en: 'the last 3 months', hi: 'पिछले 3 माह' },
    n4MYear: { en: 'this year', hi: 'इस साल' },
    n4MNoSpend: { en: 'No spending recorded for {0}', hi: '{0} का कोई खर्च दर्ज नहीं' },
    n4MPerKm: { en: 'Cost per km', hi: 'प्रति किमी खर्च' },
    n4MKmRun: { en: '{0} km run', hi: '{0} किमी चले' },
    n4MCannotAdd: { en: 'One part could not be read, so the total is not shown.', hi: 'एक हिस्सा पढ़ा नहीं जा सका, इसलिए कुल नहीं दिख रहा।' },
    n4MSix: { en: 'The six add up to the total · updated {0}', hi: 'छहों मिलकर कुल बनते हैं · {0} अपडेट हुआ' },
    n4MPart_fuel: { en: 'Fuel & AdBlue', hi: 'ईंधन और AdBlue' },
    n4MPart_parts: { en: 'Parts', hi: 'पुर्ज़े' },
    n4MPart_labour: { en: 'Labour', hi: 'मज़दूरी' },
    n4MPart_outside: { en: 'Outside work', hi: 'बाहर का काम' },
    n4MPart_trip: { en: 'Trip cash', hi: 'ट्रिप का कैश' },
    n4MPart_misc: { en: 'Misc', hi: 'अन्य' },
    n4MCostliest: { en: 'Costliest buses', hi: 'सबसे महँगी बसें' },
    n4MAllN: { en: 'All {0}', hi: 'सब {0}' },
    n4MPerKmLine: { en: '{0} a km · {1} km', hi: '{0} प्रति किमी · {1} किमी' },
    n4MNoKm: { en: 'No trusted km yet', hi: 'भरोसेमंद किमी अभी नहीं' },
    n4MOwed: { en: 'Owed', hi: 'बकाया' },
    n4MUnpaid: { en: 'Unpaid supplier bills', hi: 'सप्लायर के बिना भरे बिल' },
    n4MOver30: { en: 'Over 30 days', hi: '30 दिन से ज़्यादा' },
    n4MOpenBills: { en: 'Open the bills', hi: 'बिल खोलें' },
    n4MNoNames: { en: 'Supplier names are not shown for your login.', hi: 'आपके लॉगिन पर सप्लायर के नाम नहीं दिखते।' },
    n4MChallans: { en: 'Challans', hi: 'चालान' },
    n4MTrips: { en: 'Trip cash', hi: 'ट्रिप का कैश' },
    n4MBillsTitle: { en: 'Supplier bills', hi: 'सप्लायर के बिल' },
    n4MNoBills: { en: 'No unpaid bills', hi: 'कोई बिल बकाया नहीं' },
    n4MChallansTitle: { en: 'Challans', hi: 'चालान' },
    n4MNoChallans: { en: 'No unpaid challans', hi: 'कोई चालान बकाया नहीं' },
    n4MTripsTitle: { en: 'Trip cash', hi: 'ट्रिप का कैश' },
    n4MNoTrips: { en: 'No trips in this period', hi: 'इस अवधि में कोई ट्रिप नहीं' },
    n4MTripOpen: { en: 'Open', hi: 'चालू' },
    n4MTripShut: { en: 'Closed', hi: 'बंद' },
    n4MTripSpent: { en: '{0} spent', hi: '{0} खर्च' },
    n4MCostliestTitle: { en: 'Costliest buses', hi: 'सबसे महँगी बसें' },
    n4MNoEntries: { en: 'Nothing recorded under {0}', hi: '{0} में कुछ दर्ज नहीं' },
    n4MDiesel: { en: 'Diesel {0} L', hi: 'डीज़ल {0} ली' },
    n4MAdblue: { en: 'AdBlue {0} L', hi: 'AdBlue {0} ली' },
    n4MJobParts: { en: 'Parts on a job card', hi: 'जॉब कार्ड के पुर्ज़े' },
    n4MJobLabour: { en: 'Labour on a job card', hi: 'जॉब कार्ड की मज़दूरी' },
    n4MJobOutside: { en: 'Outside work on a job card', hi: 'जॉब कार्ड का बाहर का काम' },
    n4MSentOut: { en: 'Piece sent out or returned', hi: 'पुर्ज़ा भेजा या लौटा' },
    n4MTripExp: { en: 'Trip expense', hi: 'ट्रिप का खर्च' },
    n4MExp_diesel: { en: 'Diesel on the road', hi: 'रास्ते में डीज़ल' },
    n4MExp_fastag: { en: 'FASTag', hi: 'FASTag' },
    n4MExp_food: { en: 'Food', hi: 'खाना' },
    n4MExp_breakdown: { en: 'Breakdown', hi: 'ब्रेकडाउन' },
    n4MExp_police: { en: 'Police', hi: 'पुलिस' },
    n4MExp_rto: { en: 'RTO', hi: 'RTO' },
    n4MExp_toll: { en: 'Toll in cash', hi: 'नकद टोल' },
    n4MExp_other: { en: 'Other', hi: 'और कुछ' },
    n4MIncident: { en: 'Damage not on a job card', hi: 'बिना जॉब कार्ड का नुकसान' },
    n4MMore: { en: '{0} shown. {1} more.', hi: '{0} दिख रहे हैं। {1} और हैं।' }
  });

  var DAY = 86400000;
  var PERIODS = ['this', 'last', 'm3', 'year'];
  var PIT_CAP = 5, ENTRY_CAP = 200;
  var STORES = ['fuel', 'def', 'jobcards', 'ledger', 'trips', 'incidents', 'components', 'buses', 'purchases', 'challans', 'meta'];

  function T() { return root.NextToday.util; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function list(v) { return Array.isArray(v) ? v : null; }

  /* ===== windows (money.js windowOf) ======================================================================= */

  function monthStart(ms, back) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth() - (back || 0), 1, 0, 0, 0, 0).getTime(); }
  function yearStart(ms) { var d = new Date(ms); return new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0).getTime(); }
  function windowOf(id, now) {
    if (id === 'last') return { from: monthStart(now, 1), to: monthStart(now, 0) - 1 };
    if (id === 'm3') return { from: monthStart(now, 2), to: now };
    if (id === 'year') return { from: yearStart(now), to: now };
    return { from: monthStart(now, 0), to: now };
  }
  function daysOf(win) { return Math.max((win.to - win.from) / DAY, 1 / 86400); }

  /* money.js readingsOf(): every odometer reading this device holds for a bus, with its time, from the fills, the job
     cards and the bus itself. A reading whose time had to be guessed can become the wrong end of a span, so one
     without a time is not taken. */
  function readingsOf(cache) {
    var by = {}, i, r, at;
    function add(busId, km, when) {
      if (busId == null || !isNum(when)) return;
      (by[busId] || (by[busId] = [])).push({ km: km, at: when });
    }
    var fuel = list(cache.fuel) || [];
    for (i = 0; i < fuel.length; i++) { r = fuel[i]; if (live(r)) add(r.busId, r.odometer, r.at); }
    var cards = list(cache.jobcards) || [];
    for (i = 0; i < cards.length; i++) {
      r = cards[i];
      if (!live(r)) continue;
      at = isNum(r.enterAt) ? r.enterAt : (isNum(r.createdAt) ? r.createdAt : Date.parse(r.jobDate));
      add(r.busId, r.odometer, at);
    }
    var buses = list(cache.buses) || [];
    for (i = 0; i < buses.length; i++) { r = buses[i]; if (live(r)) add(r.id, r.odometer, isNum(r.odometerAt) ? r.odometerAt : undefined); }
    return by;
  }

  /* ===== totals ============================================================================================ */

  var memo = { key: null, out: null };

  /* The whole Money answer for a period; pure, so the test holds it on a fixture. `missing` names the stores of the
     cost not read yet: a total over half the records is not drawn as a total. */
  function totals(cache, period, now) {
    cache = cache || {};
    var id = PERIODS.indexOf(period) >= 0 ? period : 'this';
    var u = T();
    var sig = u.sigOf(u.COST_STORES.concat(['buses', 'meta']));
    var key = sig === null ? null : sig + '|' + id + '|' + Math.floor(now / 60000);
    if (key !== null && memo.key === key) return memo.out;

    var win = windowOf(id, now), days = daysOf(win);
    var missing = u.unread(cache, u.COST_STORES.concat(['buses']));
    var out = { period: id, win: win, missing: missing, total: null, complete: false, parts: [], perBus: [], km: 0, perKm: null, pit: [], left: [], why: 'unknown' };
    if (missing.length) {
      out.parts = u.PART_IDS.map(function (p) { return { id: p, value: null, n: 0, share: null }; });
      return out;
    }
    var buckets = u.bucketByBus(cache), garage = u.garageOf(cache), per = [];
    var agg = u.fleetOver(cache, buckets, garage, days, win.to, per);
    var reads = readingsOf(cache), O = root.Odo, i;
    var buses = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) buses[b.id] = b; });
    var entries = [];
    for (i = 0; i < per.length; i++) {
      var b = buses[per[i].busId], c = per[i].cost;
      var km = null;
      if (O && typeof O.kmOver === 'function' && b) { var k = O.kmOver(b, reads[b.id] || [], win.from, win.to); km = k && k.ok === true ? k.km : null; }
      var tot = c && c.complete === true && isNum(c.total) ? c.total : null;
      out.perBus.push({ busId: per[i].busId, reg: b ? (b.regNo || b.id) : String(per[i].busId), cost: c, total: c && isNum(c.total) ? c.total : null, complete: tot !== null, km: km });
      entries.push({ busId: per[i].busId, total: tot, km: km });
    }
    var C = root.Cost, fleet = C && C.fleetPerKm ? C.fleetPerKm(entries) : { perKm: null, km: 0 };
    var sum = 0;
    agg.parts.forEach(function (p) { if (isNum(p.value)) sum += p.value; });
    out.parts = agg.parts.map(function (p) {
      return { id: p.id, value: p.value, n: p.n, share: isNum(p.value) && sum > 0 ? p.value / sum : null };
    });
    out.total = agg.total; out.complete = agg.complete; out.left = agg.left; out.why = agg.why;
    out.km = fleet.km; out.perKm = fleet.perKm;
    /* the costliest: a COMPLETE total only (pitOf), most first, registration to break a tie */
    out.pit = out.perBus.filter(function (r) { return r.complete; }).sort(function (a, b) { return b.total - a.total || String(a.reg).localeCompare(String(b.reg)); });
    if (key !== null) memo = { key: key, out: out };
    return out;
  }

  /* What a trip's expense was for. Every app writes it as `cat`, one of these eight (app.js EXPENSE_CATS, v2/screens/
     money.js moCat...); this read `category`, which none of them writes, so every expense was a "Trip expense" (review,
     22 Dec 2026). A kind there is no word for is shown as it was written. */
  var EXPENSES = ['diesel', 'fastag', 'food', 'breakdown', 'police', 'rto', 'toll', 'other'];
  function expenseName(e) {
    var kind = String(e.cat || e.category || '');
    return EXPENSES.indexOf(kind) >= 0 ? W.t('n4MExp_' + kind) : kind || W.t('n4MTripExp');
  }

  /* what one category holds, for its sheet: date, what, bus, amount. The three repair parts come card by card from
     Cost.forCard (the same partsOf/labourOf/cardsOutsideOf as the totals, healed from the ledger); the rest are the
     records themselves. */
  function entries(cache, partId, win) {
    var u = T(), C = root.Cost, out = [], i;
    var buses = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) buses[b.id] = b; });
    var reg = function (id) { var b = buses[id]; return b ? String(b.regNo || b.id) : String(id == null ? '' : id); };
    var inWin = function (at) { return isNum(at) && at >= win.from && at <= win.to; };
    var add = function (at, what, busId, amount) { if (isNum(amount)) out.push({ at: at, what: what, reg: reg(busId), busId: busId, amount: amount }); };
    if (partId === 'fuel') {
      (list(cache.fuel) || []).forEach(function (f) { if (live(f) && inWin(f.at) && isNum(f.cost)) add(f.at, W.t('n4MDiesel', [isNum(f.litres) ? Math.round(f.litres) : '—']), f.busId, f.cost); });
      (list(cache.def) || []).forEach(function (f) { if (live(f) && inWin(f.at) && isNum(f.cost)) add(f.at, W.t('n4MAdblue', [isNum(f.litres) ? Math.round(f.litres) : '—']), f.busId, f.cost); });
    } else if (partId === 'parts' || partId === 'labour' || (partId === 'outside')) {
      var ymd = function (ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); };
      var lo = ymd(win.from), hi = ymd(win.to), garage = u.garageOf(cache);
      (list(cache.jobcards) || []).forEach(function (j) {
        if (!live(j) || !C || !C.forCard) return;
        var day = typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate) ? j.jobDate.slice(0, 10) : null;
        var t = isNum(j.enterAt) ? j.enterAt : (isNum(j.createdAt) ? j.createdAt : null);
        if (!day && t !== null) day = ymd(t);
        if (!day || day < lo || day > hi) return;
        var fc = C.forCard(j, { ledger: list(cache.ledger) || [], garage: garage });
        var part = null;
        for (var k = 0; k < fc.parts.length; k++) if (fc.parts[k].id === partId) part = fc.parts[k];
        if (part && isNum(part.value) && part.value > 0) {
          add(t !== null ? t : Date.parse(day), String(j.problem || '') || W.t(partId === 'parts' ? 'n4MJobParts' : partId === 'labour' ? 'n4MJobLabour' : 'n4MJobOutside'), j.busId, part.value);
        }
      });
      if (partId === 'outside') {
        (list(cache.components) || []).forEach(function (c) {
          if (!live(c)) return;
          (c.history || []).forEach(function (h) {
            if (!h || (h.type !== 'send-out' && h.type !== 'return') || !inWin(h.at)) return;
            var cost = h.cost == null ? 0 : h.cost;
            if (isNum(cost) && cost > 0) add(h.at, W.t('n4MSentOut'), h.busId != null ? h.busId : c.busId, cost);
          });
        });
      }
    } else if (partId === 'trip') {
      (list(cache.trips) || []).forEach(function (t) {
        if (!live(t) || !inWin(t.startedAt)) return;
        (t.expenses || []).forEach(function (e) { if (e && isNum(e.amount)) add(t.startedAt, expenseName(e), t.busId, e.amount); });
      });
    } else if (partId === 'misc') {
      (list(cache.incidents) || []).forEach(function (r) {
        if (live(r) && inWin(r.at) && isNum(r.cost) && r.cost > 0) add(r.at, String(r.note || '') || W.t('n4MIncident'), r.busId, r.cost);
      });
    }
    out.sort(function (a, b) { return b.at - a.at; });
    return out;
  }

  /* ===== drawing =========================================================================================== */

  function Kt() { return root.Kit; }
  function Ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return Kt().esc(s); }
  var state = { period: 'this', focus: null };
  var SWATCH = { fuel: 'ink', parts: 'amber', labour: 'green', outside: 'blue', trip: 'light', misc: 'slate' };

  function show(o) {
    if (o && o.period && PERIODS.indexOf(o.period) >= 0) state.period = o.period;
    state.focus = o && o.focus ? o.focus : null;
  }

  function periodName(id, now) {
    var d = new Date(now), loc = W.lang() === 'hi' ? 'hi-IN' : 'en-IN';
    if (id === 'm3') return W.t('n4MLast3');
    if (id === 'year') return W.t('n4MYear');
    var at = id === 'last' ? new Date(d.getFullYear(), d.getMonth() - 1, 1) : d;
    try { return at.toLocaleDateString(loc, { month: 'long' }); } catch (e) { return ''; }
  }
  function perKmText(v) { return isNum(v) && root.fmt ? '₹' + root.fmt.oneDecimal(v) : '—'; }

  function totalCard(m, now, coming) {
    var u = T();
    var name = periodName(m.period, now);
    if (coming) return Kt().skeleton(2) + '<p class="k-foot">' + esc(coming) + '</p>';
    if (m.missing.length) return Kt().skeleton(2);
    var anySpend = m.parts.some(function (p) { return isNum(p.value) && p.value > 0; });
    if (m.total === 0 || (m.total !== null && !anySpend)) {
      return '<div class="n4-card n4-nospend">' + esc(W.t('n4MNoSpend', [name])) + '</div>';
    }
    var figure = m.total === null ? '—' : u.lakh(m.total, 2);
    var bar = '';
    if (m.total !== null) {
      bar = '<div class="n4-stack" role="img">' + m.parts.map(function (p) {
        if (!isNum(p.value) || p.value <= 0) return '';
        return '<span class="n4-seg n4-sw-' + SWATCH[p.id] + '" style="flex:' + Math.max(1.2, p.value / m.total * 100).toFixed(2) + '"></span>';
      }).join('') + '</div>';
    }
    var line = m.perKm !== null && m.km > 0 ? '<p class="n4-sub">' + esc(W.t('n4MPerKmLine', [perKmText(m.perKm), u.group(Math.round(m.km))])) + '</p>' : '';
    var note = m.total === null ? '<p class="n4-warn">' + esc(W.t('n4MCannotAdd')) + '</p>'
      : (!m.complete ? '<p class="n4-warn k-tone-amber">' + esc(W.t('n4NotComplete')) + '</p>' : '');
    return '<div class="n4-card n4-total"><span class="n4-eyebrow">' + esc(W.t('n4MLabel', [name])) + '</span>' +
      '<span class="n4-total-v">' + esc(figure) + '</span>' + line + bar + note + '</div>';
  }

  function categoryRows(m) {
    var K = Kt(), u = T();
    return '<div class="n4-card n4-cats">' + m.parts.map(function (p) {
      var pct = isNum(p.share) ? Math.round(p.share * 100) : null;
      var amt = isNum(p.value) ? u.lakh(p.value, 2) : '—';
      return '<button type="button" class="n4-cat" data-act="n4Cat" data-args="' + p.id + '" data-control="money-categories">' +
        '<span class="n4-sw n4-sw-' + SWATCH[p.id] + '"></span><span class="n4-cat-n">' + esc(W.t('n4MPart_' + p.id)) + '</span>' +
        '<span class="n4-cat-r"><span class="n4-cat-a' + (isNum(p.value) && p.value === 0 ? ' zero' : '') + '">' + esc(amt) + '</span>' +
        '<span class="n4-cat-p">' + (pct !== null && pct >= 1 ? pct + '%' : '') + '</span></span>' +
        '<span class="k-chev">' + Ic('chevron', 14) + '</span></button>';
    }).join('') + '</div>';
  }

  function pitGroup(m, ctx) {
    var K = Kt(), u = T();
    if (!m.pit.length) return '';
    var rows = m.pit.slice(0, PIT_CAP).map(function (r, i) {
      var perKm = isNum(r.km) && r.km > 0 ? r.total / r.km : null;
      return K.row({
        act: 'n4Bus', args: String(r.busId), title: { html: '<span class="n4-rank">' + (i + 1) + '</span>' + esc(r.reg) },
        sub: perKm !== null ? W.t('n4MPerKmLine', [perKmText(perKm), u.group(Math.round(r.km))]) : W.t('n4MNoKm'),
        right: { text: u.lakh(r.total, 2) }, chevron: true
      });
    });
    return K.group({ head: { title: W.t('n4MCostliest'), link: { label: W.t('n4MAllN', [m.pit.length]), act: 'n4AllBuses' } }, rows: rows });
  }

  function owedGroup(m, ctx, cache, now, coming) {
    var K = Kt(), u = T();
    if (!ctx.can('bills') && !ctx.can('viewSpendTotals')) return '';
    var d = coming ? null : u.dues(cache, now);
    if (!d) return K.skeleton(1);
    var rows = [
      K.row({ title: W.t('n4MUnpaid'), right: { text: u.lakh(d.amount, 2) } }),
      K.row({ title: W.t('n4MOver30'), right: d.old > 0 ? { text: String(d.old), tone: 'red' } : { text: String(d.old) } })
    ];
    if (ctx.can('bills')) rows.push(K.row({ act: 'n4Bills', title: W.t('n4MOpenBills'), chevron: true, control: 'money-bills' }));
    if (typeof App !== 'undefined' && App.slotRows) rows = rows.concat(App.slotRows('moneyOwed', ctx));      // "By supplier" (suppliers.js)
    return '<div id="n4-owed">' + K.group({ head: W.t('n4MOwed'), rows: rows, foot: ctx.can('bills') ? undefined : W.t('n4MNoNames') }) + '</div>';
  }

  function moreGroup(ctx) {
    var K = Kt(), rows = [];
    if (ctx.can('challans')) rows.push(K.row({ act: 'n4Challans', title: W.t('n4MChallans'), icon: { name: 'receipt', tone: 'red' }, chevron: true, control: 'money-challans' }));
    if (ctx.can('money')) rows.push(K.row({ act: 'n4Trips', title: W.t('n4MTrips'), icon: { name: 'money', tone: 'blue' }, chevron: true, control: 'money-trips' }));
    /* the slice rows ("By company"); the guard is fleet.js's, so a node test of this file alone still draws */
    if (typeof App !== 'undefined' && App.slotRows) rows = rows.concat(App.slotRows('moneyMore', ctx));
    return rows.length ? K.group({ rows: rows }) : '';
  }

  function periodBar() {
    var K = Kt();
    return K.segmented({
      id: 'n4Period', on: state.period,
      items: [{ id: 'this', label: W.t('thisMonth') }, { id: 'last', label: W.t('lastMonth') }, { id: 'm3', label: W.t('threeMonths') }, { id: 'year', label: W.t('year') }]
    });
  }

  /* The body both places draw: period, total, six rows, cost per km, the costliest, what is owed, the extras. */
  function body(ctx) {
    var K = Kt(), u = T();
    var names = STORES.slice();
    u.ensureLoaded(ctx, names);
    var cache = u.cacheNow(), now = ctx.now(), coming = u.arriving(ctx);
    var m = totals(cache, state.period, now), total = totalCard(m, now, coming);
    var html = '<div class="n4-seg-wrap" data-control="money-period">' + periodBar() + '</div>' +
      /* viewSpendTotals is what this card is (UX F14); the wrapper names the control through loading and no-spend states */
      (ctx.can('viewSpendTotals') ? '<div data-control="money-total">' + total + '</div>' : total);
    /* no sum, no rank and no "nothing spent" over the part of the records that has come (app.js ctx.arriving) */
    if (!coming && !m.missing.length) {
      var anySpend = m.parts.some(function (p) { return isNum(p.value) && p.value > 0; });
      if (anySpend || m.total === null) {
        html += categoryRows(m);
        html += '<div class="n4-card n4-cpk"><span class="n4-cpk-l">' + esc(W.t('n4MPerKm')) + '</span><span class="n4-cpk-v">' + esc(perKmText(m.perKm)) + '</span></div>';
        var at = u.lastSyncAt();
        html += '<p class="k-foot">' + esc(W.t('n4MSix', [at ? K.ago(at, now) : W.t('justNow')])) + '</p>';
      }
      html += pitGroup(m, ctx);
    }
    html += owedGroup(m, ctx, cache, now, coming) + moreGroup(ctx);
    return html;
  }

  /* One delegated wiring for the body. `repaint()` draws the body again after a change of period; the sheets open over
     the place the person is on, whichever of the two it is. */
  function wire(el, ctx, repaint) {
    var K = Kt();
    K.on(el, 'n4Period', function (b) { state.period = String(b.args); state.focus = null; repaint(); });
    K.on(el, 'n4Cat', function (b) { ctx.open('moneyCategory', { id: String(b.args), period: state.period }, b); });
    K.on(el, 'n4Bus', function (b) { ctx.open('bus', { id: String(b.args) }, b); });
    K.on(el, 'n4AllBuses', function (b) { ctx.open('n4Costliest', { period: state.period }, b); });
    K.on(el, 'n4Bills', function (b) { ctx.open('n4Bills', {}, b); });
    K.on(el, 'n4Challans', function (b) { ctx.open('n4Challans', {}, b); });
    K.on(el, 'n4Trips', function (b) { ctx.open('n4Trips', { period: state.period }, b); });
    /* Kit.on keeps one handler per act per element, so this and fleet.js's own 'slot' handler on the same element are
       one listener calling one function: a tap opens the sheet once (test_next_s9.js holds it). */
    if (typeof App !== 'undefined' && App.slotRows) K.on(el, 'slot', App.slotOpen(ctx));
  }

  /* After a tap on "Owed" in Today: the owed group is brought into view once. */
  function settle(el) {
    if (state.focus !== 'owed') return;
    state.focus = null;
    var t = el.querySelector('#n4-owed');
    if (t && t.scrollIntoView) { try { t.scrollIntoView({ block: 'center' }); } catch (e) { t.scrollIntoView(); } }
  }

  function render(el, ctx) {
    var K = Kt(), u = ctx.user || {};
    el.innerHTML = '<div class="n4 n4-money">' + K.header({ title: W.t('money'), avatar: { id: u.id, name: T().avatarName(u) } }) + '<div data-n4-body>' + body(ctx) + '</div></div>';
    var host = el.querySelector('[data-n4-body]');
    wire(el, ctx, function () { host.innerHTML = body(ctx); });
    settle(el);
  }

  /* ===== sheets ============================================================================================ */

  function categorySpec(args, ctx) {
    var K = Kt(), u = T();
    var id = String(args && args.id || 'fuel'), period = args && args.period || state.period;
    var cache = u.cacheNow(), now = ctx.now(), win = windowOf(period, now);
    var m = totals(cache, period, now);
    var part = null;
    m.parts.forEach(function (p) { if (p.id === id) part = p; });
    var list2 = entries(cache, id, win);
    var cut = list2.slice(0, ENTRY_CAP);
    var rows = cut.map(function (e) {
      return K.row({ act: e.busId != null ? 'n4Bus' : undefined, args: e.busId != null ? String(e.busId) : undefined, title: e.what, sub: e.reg + ' · ' + K.ago(e.at, now), right: { text: u.rupees(e.amount) } });
    });
    var name = W.t('n4MPart_' + id);
    var html = '<div class="n4-sheet-total"' + (ctx.can('viewSpendTotals') ? ' data-control="money-sheet-total"' : '') + '>' + esc(part && isNum(part.value) ? u.lakh(part.value, 2) : '—') + '</div>' +
      (rows.length ? K.group({ rows: rows, foot: list2.length > ENTRY_CAP ? W.t('n4MMore', [ENTRY_CAP, list2.length - ENTRY_CAP]) : undefined })
        : K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4MNoEntries', [name])) + '</span>' } })] }));
    return {
      name: 'moneyCategory', title: name, detent: 'large', body: html,
      onOpen: function (h) { K.on(h.el, 'n4Bus', function (b) { ctx.open('bus', { id: String(b.args) }, b); }); }
    };
  }

  function costliestSpec(args, ctx) {
    var K = Kt(), u = T();
    var m = totals(u.cacheNow(), args && args.period || state.period, ctx.now());
    var rows = m.pit.slice(0, ENTRY_CAP).map(function (r, i) {
      return K.row({ act: 'n4Bus', args: String(r.busId), title: { html: '<span class="n4-rank">' + (i + 1) + '</span>' + esc(r.reg) }, right: { text: u.lakh(r.total, 2) }, chevron: true });
    });
    return {
      name: 'n4Costliest', title: W.t('n4MCostliestTitle'), detent: 'large',
      body: rows.length ? K.group({ rows: rows }) : K.empty({ icon: 'money', title: W.t('n4MNoEntries', [W.t('n4MCostliest')]) }),
      onOpen: function (h) { K.on(h.el, 'n4Bus', function (b) { ctx.open('bus', { id: String(b.args) }, b); }); }
    };
  }

  /* The store's bills list, read-only for the owner: unpaid bills newest first, the supplier shown only to a login
     that holds `bills` (a login without it never reaches this sheet; the check is here as well). */
  function billsSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow(), now = ctx.now();
    var bills = (list(cache.purchases) || []).filter(function (p) { return live(p) && p.paymentStatus !== 'paid'; })
      .sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    var rows = bills.slice(0, ENTRY_CAP).map(function (p) {
      var age = isNum(p.at) ? Math.floor((now - p.at) / DAY) : null;
      return K.row({
        title: ctx.can('bills') ? String(p.supplier || W.t('n4IBillNoName')) : W.t('n4IBillNoName'),
        sub: age === null ? '' : (age > 30 ? W.t('n4IDays', [age]) : W.t(age === 1 ? 'n4IDay' : 'n4IDays', [age])),
        right: isNum(p.amount) ? { text: u.rupees(p.amount), tone: age !== null && age > 30 ? 'red' : undefined } : { text: '—' }
      });
    });
    return {
      name: 'n4Bills', title: W.t('n4MBillsTitle'), detent: 'large',
      body: rows.length ? K.group({ rows: rows }) : K.empty({ icon: 'check-circle', title: W.t('n4MNoBills') })
    };
  }

  function challansSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow();
    var byReg = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) byReg[String(b.regNo || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()] = b; });
    var rows = (list(cache.challans) || []).filter(function (c) { return live(c) && c.pendingCount > 0; })
      .sort(function (a, b) { return (b.pendingFine || 0) - (a.pendingFine || 0); })
      .map(function (c) {
        var b = byReg[String(c.rc || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()];
        return K.row({
          act: b ? 'n4Bus' : undefined, args: b ? String(b.id) : undefined, title: String((b && b.regNo) || c.rc),
          sub: c.pendingCount === 1 ? W.t('n4IChallanOne') : W.t('n4IChallanN', [c.pendingCount]),
          right: isNum(c.pendingFine) ? { text: u.rupees(c.pendingFine), tone: 'red' } : undefined, chevron: !!b
        });
      });
    var coming = u.arriving(ctx);
    return {
      name: 'n4Challans', title: W.t('n4MChallansTitle'), sub: coming || undefined, detent: 'large',
      body: rows.length ? K.group({ rows: rows }) : coming ? K.skeleton(3) : K.empty({ icon: 'check-circle', title: W.t('n4MNoChallans') }),
      onOpen: function (h) { K.on(h.el, 'n4Bus', function (b) { ctx.open('bus', { id: String(b.args) }, b); }); }
    };
  }

  /* money.js tripsOf(): the trips of the period, open ones first, then the most recently closed. Read-only here:
     allowance and expenses are written on the v2 screen's rules, which this slice does not carry (said in its report). */
  function tripsSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow(), now = ctx.now();
    var win = windowOf(args && args.period || state.period, now);
    var buses = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) buses[b.id] = b; });
    var trips = (list(cache.trips) || []).filter(function (t) { return live(t) && isNum(t.startedAt) && t.startedAt >= win.from && t.startedAt <= win.to; });
    trips.sort(function (a, b) {
      var ao = a.status !== 'closed', bo = b.status !== 'closed';
      if (ao !== bo) return ao ? -1 : 1;
      return (b.closedAt || b.startedAt) - (a.closedAt || a.startedAt);
    });
    var rows = trips.slice(0, ENTRY_CAP).map(function (t) {
      var spent = 0, ok = true;
      (t.expenses || []).forEach(function (e) { if (isNum(e && e.amount)) spent += e.amount; else ok = false; });
      var b = buses[t.busId];
      return K.row({
        title: b ? String(b.regNo || b.id) : String(t.busId || ''), sub: K.ago(t.startedAt, now),
        right: { text: t.status === 'closed' ? (ok ? W.t('n4MTripSpent', [u.rupees(spent)]) : W.t('n4MTripShut')) : W.t('n4MTripOpen') }
      });
    });
    var coming = u.arriving(ctx);
    return {
      name: 'n4Trips', title: W.t('n4MTripsTitle'), sub: coming || undefined, detent: 'large',
      body: rows.length ? K.group({ rows: rows }) : coming ? K.skeleton(3) : K.empty({ icon: 'money', title: W.t('n4MNoTrips') })
    };
  }

  if (typeof App !== 'undefined') {
    App.screen('money', {
      word: 'money', icon: 'money', render: render,
      controls: {
        money: { id: 'money-categories', where: 'screen' },
        viewSpendTotals: { id: 'money-total', where: 'screen' },
        bills: { id: 'money-bills', where: 'screen' },
        challans: { id: 'money-challans', where: 'screen' }
      }
    });
    /* the supervisor reaches Money as a Fleet segment, not as the Money screen, so the capability is also declared on the
       sheet that shows a category's total (sheets count for every role in test_next_caps) */
    App.defineSheet('moneyCategory', categorySpec, { viewSpendTotals: { id: 'money-sheet-total', where: 'sheet:moneyCategory' } });
    App.defineSheet('n4Costliest', costliestSpec);
    App.defineSheet('n4Bills', billsSpec);
    App.defineSheet('n4Challans', challansSpec);
    App.defineSheet('n4Trips', tripsSpec);
  }

  var api = {
    totals: totals, entries: entries, windowOf: windowOf, PERIODS: PERIODS, STORES: STORES,
    body: body, wire: wire, show: show, settle: settle, _state: state
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
