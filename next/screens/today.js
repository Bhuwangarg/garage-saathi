/* Saathi Next -- owner Today, and the small things the four owner screens share. Plain script, ES5; global NextToday.
 * Styles: next/screens/owner.css. Test: test_next_owner.js.
 * Spec: saathi-next-ui.md 7.3.1, ux.md "Owner", the look is docs/v2/plan/juice/owner.html (Today).
 *
 * WHAT IS HERE. The Today screen, the pure `figures(cache, now)` behind it, and `NextToday.util`: the rupee/lakh
 * words, the garage's day and week, "live", and the one cost pass over the fleet. inbox.js, money.js and fleet.js
 * read util at the moment they draw (never at load), so a node test that loads only one of them still reads
 * the others' words from the table it loaded all four into.
 *
 * RULES FROM v2, re-implemented (no v2/screens file is loaded; the ids below name the source):
 *   - the running cost of the last 30 days and the 30 before: v2/screens/today.js fleetCost() and kpiOwner() -- one
 *     Cost.forBus per bus over the stores Cost reads, bucketed by bus ONCE, the chip compared only when both windows
 *     are complete. v2's tile is the REPAIR cost (parts, labour, outside); this hero is the six-part RUNNING cost the
 *     UI spec asks for ("Running cost . 30 days"), so it reads the same figure Money's "This month" does.
 *   - buses on the road, in the workshop, away: today.js fleetStanding() over jobs.js listCards('open'|'away') and
 *     busesOf() -- counted by BUS, so the three add up to the fleet.
 *   - owed to suppliers: money.js duesOf() (every bill not marked paid; a bill with no number makes the figure a dash).
 *   - the Monday summary: today.js thisWeek() and weekKey() -- the week is the GARAGE's (IST), never the device's.
 *   - diesel this week: Monday to now on the garage's calendar over the `fuel` store (AdBlue is its own store).
 * Every figure that cannot be worked out is null, drawn as a dash: unknown and zero never look alike. */
var NextToday = (function (root) {
  'use strict';

  W.register({
    n4Eyebrow: { en: 'Running cost · 30 days', hi: 'चालू खर्च · 30 दिन' },
    n4More: { en: '{0}% more than the 30 days before', hi: 'पिछले 30 दिनों से {0}% ज़्यादा' },
    n4Less: { en: '{0}% less than the 30 days before', hi: 'पिछले 30 दिनों से {0}% कम' },
    n4Same: { en: 'About the same as the 30 days before', hi: 'पिछले 30 दिनों के लगभग बराबर' },
    n4NotComplete: { en: 'Not complete', hi: 'पूरा नहीं' },
    n4Updated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' },
    n4WeekBars: { en: 'Cost per week, last four weeks', hi: 'हर हफ़्ते का खर्च, पिछले चार हफ़्ते' },
    n4TileRoad: { en: 'Buses on road', hi: 'सड़क पर बसें' },
    n4TileOf: { en: 'of {0}', hi: 'में से {0}' },
    n4TileShop: { en: 'In the workshop', hi: 'वर्कशॉप में' },
    n4TileOwed: { en: 'Owed to suppliers', hi: 'सप्लायर का बकाया' },
    n4TileDiesel: { en: 'Diesel this week', hi: 'इस हफ़्ते डीज़ल' },
    n4Waiting: { en: 'Waiting for you', hi: 'आपके इंतज़ार में' },
    n4NothingWaiting: { en: 'Nothing is waiting for you', hi: 'आपके इंतज़ार में कुछ नहीं है' },
    n4Sentence: { en: 'This week, in a sentence', hi: 'इस हफ़्ते, एक वाक्य में' },
    n4NoSummary: { en: 'No summary for this week yet.', hi: 'इस हफ़्ते का सारांश अभी नहीं है।' },
    n4SummaryFoot: { en: 'Written by Claude from this week’s records · {0}', hi: 'इस हफ़्ते के रिकॉर्ड से Claude ने लिखा · {0}' },
    n4Lakh: { en: 'lakh', hi: 'लाख' },
    n4Crore: { en: 'crore', hi: 'करोड़' },
    n4CouldNotRead: { en: 'Some records could not be read yet', hi: 'कुछ रिकॉर्ड अभी पढ़े नहीं जा सके' }
  });

  var DAY = 86400000;
  var COST_STORES = ['fuel', 'def', 'jobcards', 'ledger', 'trips', 'incidents', 'components'];
  /* every store the Today screen asks for itself; the Inbox rows add their own (NextInbox.stores) */
  var STORES = COST_STORES.concat(['buses', 'purchases', 'meta', 'digest']);

  /* ===== util ============================================================================================== */

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function list(v) { return Array.isArray(v) ? v : null; }
  function Cs() { return root.Cost || null; }
  function Fm() { return root.fmt || null; }

  /* v2/fmt.js has no lakh: an owner reads a lakh figure as "20.6 lakh", and a whole-rupee string of seven digits is
     a sum to do in the head. Under a lakh it is fmt.rupees. Never throws: a non-number is a dash. */
  function lakh(v, dp) {
    if (!isNum(v)) return '—';
    var a = Math.abs(v), sign = v < 0 ? '−' : '';
    var d = dp === undefined ? 1 : dp;
    if (a >= 1e7) return sign + '₹' + (a / 1e7).toFixed(d) + ' ' + W.t('n4Crore');
    if (a >= 1e5) return sign + '₹' + (a / 1e5).toFixed(d) + ' ' + W.t('n4Lakh');
    return Fm() ? Fm().rupees(v) : '₹' + Math.round(v);
  }
  function rupees(v) { return isNum(v) && Fm() ? Fm().rupees(v) : '—'; }
  function group(v) { return isNum(v) && Fm() ? Fm().groupIndian(v) : '—'; }

  /* The garage's calendar (v2/night.js dayKey: IST), asked of Night so there is one definition of it. */
  function dayKey(ms) {
    var N = root.Night;
    if (N && N.dayKey) return N.dayKey(ms);
    return new Date(ms + 19800000).toISOString().slice(0, 10);
  }
  /* v2/screens/today.js weekKey(): Monday's date, read back out of dayKey so the weekday is the garage's too. */
  function weekKey(ms) {
    var back = (new Date(dayKey(ms) + 'T00:00:00Z').getUTCDay() + 6) % 7;
    return dayKey(ms - back * DAY);
  }

  function sigOf(names) {
    var C = root.Cache;
    if (!C || typeof C.sigOf !== 'function') return null;
    try { return C.sigOf.apply(null, names) || null; } catch (e) { return null; }
  }
  /* Which of these stores this device has not read yet (undefined: not read; [] is read and empty). */
  function unread(cache, names) {
    var out = [];
    for (var i = 0; i < names.length; i++) if (!cache || cache[names[i]] === undefined) out.push(names[i]);
    return out;
  }

  /* Rows bucketed by bus ONCE (v2/screens/today.js bucketByBus, money.js bucketByBus): Cost.forBus then sees only its
     own bus's records, and a ledger row, which names a job and not a bus, goes to the bus of its job. A store that is
     absent stays absent (null), never []: an empty array is "read and found nothing", which is 0. */
  function bucketByBus(cache) {
    var out = {}, jobBus = {}, i, k, store, r, id;
    var cards = list(cache.jobcards);
    if (cards) for (i = 0; i < cards.length; i++) if (cards[i]) jobBus[cards[i].id] = cards[i].busId;
    for (k = 0; k < COST_STORES.length; k++) {
      store = list(cache[COST_STORES[k]]);
      if (!store) { out[COST_STORES[k]] = null; continue; }
      var m = {};
      for (i = 0; i < store.length; i++) {
        r = store[i];
        if (!r) continue;
        id = COST_STORES[k] === 'ledger' ? jobBus[r.jobId] : r.busId;
        if (id == null) continue;
        (m[id] || (m[id] = [])).push(r);
      }
      out[COST_STORES[k]] = m;
    }
    return out;
  }

  function rowsFor(buckets, busId, garage) {
    var per = { garage: garage };
    for (var k = 0; k < COST_STORES.length; k++) {
      var m = buckets[COST_STORES[k]];
      per[COST_STORES[k]] = m === null ? undefined : (m[busId] || []);
    }
    return per;
  }

  /* The fleet's six-part cost over a window ending at `end` and `days` long: the sum of each bus's Cost.forBus, the
     parts summed independently and compared through Cost.reconciles (v2/screens/money.js aggregate(): a wrong total is
     worse than no total). -> { total, complete, parts: [{id, value, n}], left } with total null when it cannot be
     trusted. `buckets` and `garage` are passed so several windows share one pass over the stores. */
  var PART_IDS = ['fuel', 'parts', 'labour', 'outside', 'trip', 'misc'];
  function fleetOver(cache, buckets, garage, days, end, perBusOut) {
    var C = Cs(), buses = list(cache.buses) || [];
    var empty = { total: null, complete: false, parts: PART_IDS.map(function (id) { return { id: id, value: null, n: 0 }; }), left: [], why: 'unknown' };
    if (!C || typeof C.forBus !== 'function' || !buses.length) return empty;
    var sums = PART_IDS.map(function (id) { return { id: id, value: 0, n: 0, bad: false }; });
    var total = null, complete = true, held = false, mismatch = false, lefts = [], i, j;
    for (i = 0; i < buses.length; i++) {
      var b = buses[i];
      if (!live(b)) continue;
      var c;
      try { c = C.forBus(b.id, days, rowsFor(buckets, b.id, garage), end); } catch (e) { c = null; }
      if (perBusOut) perBusOut.push({ busId: b.id, cost: c });
      if (!c || !list(c.parts)) { held = true; continue; }
      if (c.why === 'mismatch') mismatch = true;
      for (j = 0; j < sums.length; j++) {
        var p = c.parts[j];
        if (!p || p.id !== sums[j].id) { mismatch = true; sums[j].bad = true; }
        else if (!isNum(p.value)) sums[j].bad = true;
        else { sums[j].value += p.value; sums[j].n += p.n; }
      }
      if (isNum(c.total)) total = (total || 0) + c.total;
      if (c.complete !== true) complete = false;
      lefts.push(c.left);
    }
    var parts = sums.map(function (s) { return { id: s.id, value: s.bad ? null : s.value, n: s.n }; });
    var out = { total: null, complete: false, parts: parts, left: typeof C.mergeLeft === 'function' ? C.mergeLeft(lefts) : [], why: null };
    if (held) { out.why = 'unknown'; return out; }
    if (mismatch) { out.why = 'mismatch'; return out; }
    if (total === null) { out.why = 'unknown'; return out; }
    out.total = total;
    out.complete = complete;
    out.why = complete ? null : 'incomplete';
    if (typeof C.reconciles === 'function' && !C.reconciles(out)) { out.total = null; out.complete = false; out.why = 'mismatch'; }
    return out;
  }

  /* Buses, split three ways and counted by BUS (v2/screens/today.js fleetStanding; jobs.js listCards/busesOf): "open"
     is a card not closed (done/verified) and not away; "away" is a card flagged `outside`. A bus on both lists counts in
     the workshop. A fleet of none is unknown, not "0 of 0". */
  function standing(cache) {
    var buses = list(cache.buses), cards = list(cache.jobcards);
    if (!buses) return { onRoad: null, inShop: null, away: null, total: null, shop: {}, awayBus: {} };
    var total = 0, i;
    for (i = 0; i < buses.length; i++) if (live(buses[i])) total++;
    if (!total) return { onRoad: null, inShop: null, away: null, total: null, shop: {}, awayBus: {} };
    if (!cards) return { onRoad: null, inShop: null, away: null, total: total, shop: {}, awayBus: {} };
    var shop = {}, awayBus = {}, nShop = 0, nAway = 0;
    for (i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!live(c) || c.busId == null || c.busId === '') continue;
      if (c.status === 'done' || c.status === 'verified') continue;
      var k = String(c.busId);
      if (c.outside) awayBus[k] = true; else shop[k] = true;
    }
    Object.keys(shop).forEach(function () { nShop++; });
    Object.keys(awayBus).forEach(function (k) { if (!shop[k]) nAway++; else delete awayBus[k]; });
    var on = total - nShop - nAway;
    return { onRoad: on < 0 ? null : on, inShop: nShop, away: nAway, total: total, shop: shop, awayBus: awayBus };
  }

  /* What a bill comes to, or null when what is stored cannot be read as a sum: one reading for Money, the suppliers and
     the bill itself (sheets/billread.js num). */
  function billAmount(p) { var B = root.NextBillRead; return B ? B.num(p.amount) : isNum(p.amount) ? p.amount : null; }

  /* v2/screens/money.js duesOf(): every bill not marked paid; null while purchases are not read; a bill whose amount
     cannot be read makes the whole figure unknown rather than smaller. */
  function dues(cache, now) {
    var rows = list(cache.purchases);
    if (!rows) return null;
    var amount = 0, count = 0, old = 0, i;
    for (i = 0; i < rows.length; i++) {
      var p = rows[i];
      if (!live(p) || p.paymentStatus === 'paid') continue;
      count++;
      var a = billAmount(p);
      amount = amount === null || a === null ? null : amount + a;
      if (isNum(p.at) && Math.floor((now - p.at) / DAY) > 30) old++;
    }
    return { amount: amount, count: count, old: old };
  }

  function dieselThisWeek(cache, now) {
    var fuel = list(cache.fuel);
    if (!fuel) return null;
    var mon = weekKey(now), sum = 0, i;
    for (i = 0; i < fuel.length; i++) {
      var f = fuel[i];
      if (!live(f) || !isNum(f.at) || f.at > now || dayKey(f.at) < mon) continue;
      if (!isNum(f.cost)) return null;
      sum += f.cost;
    }
    return sum;
  }

  /* The name the header's initials are made from: the sign-in list shows "Bhuwan (Owner)", and a bracket is not an initial. */
  function avatarName(u) { return String(u && u.name || '').replace(/\s*[(\[].*$/, '').trim() || String(u && u.id || ''); }

  function garageOf(cache) { var C = Cs(); return C && C.garageOf ? C.garageOf(cache) : null; }

  /* ===== figures =========================================================================================== */

  var memo = { key: null, out: null };

  /* Every figure Today draws, from a cache and a clock; pure, so test_next_owner.js holds it on a fixture. The cost
     cannot be worked out until every store Cost reads is read (`missing` names the first): a hero over half the
     records is a smaller number presented as true. */
  function figures(cache, now) {
    cache = cache || {};
    var sig = sigOf(COST_STORES.concat(['buses', 'meta', 'jobcards', 'purchases']));
    var key = sig === null ? null : sig + '|' + Math.floor(now / 60000);
    if (key !== null && memo.key === key) return memo.out;

    var missing = unread(cache, COST_STORES.concat(['buses']));
    var st = standing(cache);
    var out = {
      now: now, missing: missing,
      onRoad: st.onRoad, inShop: st.inShop, away: st.away, fleet: st.total,
      owed: (function () { var d = dues(cache, now); return d ? d.amount : null; })(),
      diesel: dieselThisWeek(cache, now),
      cost: { total: null, complete: false, prev: null, pct: null, dir: null, weeks: null }
    };
    if (!missing.length) {
      var buckets = bucketByBus(cache), garage = garageOf(cache);
      var c30 = fleetOver(cache, buckets, garage, 30, now);
      var c60 = fleetOver(cache, buckets, garage, 60, now);
      var both = !!(c30.total !== null && c60.total !== null && c30.complete && c60.complete);
      var prev = both ? c60.total - c30.total : null;
      var pct = (isNum(prev) && prev > 0) ? Math.round((c30.total - prev) / prev * 100) : null;
      /* four weekly bars, oldest first, the newest window ending now: the shape Juice draws (W1..W4). A week that
         cannot be read is null and drawn at the floor height, never as a real small week. */
      var weeks = [];
      for (var w = 3; w >= 0; w--) {
        var f7 = fleetOver(cache, buckets, garage, 7, now - w * 7 * DAY);
        weeks.push(f7.total);
      }
      out.cost = { total: c30.total, complete: c30.complete, prev: prev, pct: pct, dir: pct === null ? null : (pct > 0 ? 'up' : (pct < 0 ? 'down' : 'same')), weeks: weeks };
    }
    if (key !== null) memo = { key: key, out: out };
    return out;
  }

  /* The Monday summary of THIS week, or null (v2/screens/today.js thisWeek): a record for the garage's current week;
     its headline and up to three lines. */
  function summaryOf(cache, now) {
    var rows = list(cache.digest);
    if (!rows) return { state: 'unread' };
    var best = null, i;
    for (i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!live(r) || !r.week) continue;
      if (!best || String(r.week) > String(best.week)) best = r;
    }
    if (!best || String(best.week) !== weekKey(now)) return { state: 'none' };
    var lines = [], secs = list(best.sections) || [], k, n;
    for (k = 0; k < secs.length && lines.length < 3; k++) {
      var ls = (secs[k] && list(secs[k].lines)) || [];
      for (n = 0; n < ls.length && lines.length < 3; n++) if (ls[n]) lines.push(String(ls[n]));
    }
    var text = (best.headline ? String(best.headline) : '') + (best.headline && lines.length ? ' ' : '') + lines.join(' ');
    return text ? { state: 'ready', text: text, week: best.week } : { state: 'none' };
  }

  /* ===== the screen ======================================================================================== */

  function Kt() { return root.Kit; }
  function Ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return Kt().esc(s); }

  /* The weekday and the month each through one Intl.DateTimeFormat per language, made once and kept, for the Inbox's
     reason (inbox.js dateText, speed audit #2c): toLocaleDateString builds a new formatter on every call, and this
     line is drawn on every redraw of Today. A day that is no date still goes to toLocaleDateString, which writes
     "Invalid Date" where format() would throw. */
  var dayFormats = {};
  function dayPart(d, loc, part) {
    if (isNaN(d.getTime())) return d.toLocaleDateString(loc);
    var k = loc + '|' + part, f = dayFormats[k];
    if (!f) { var o = {}; o[part] = 'long'; f = dayFormats[k] = new Intl.DateTimeFormat(loc, o); }
    return f.format(d);
  }
  function dateLine(ms) {
    var d = new Date(ms), loc = W.lang() === 'hi' ? 'hi-IN' : 'en-IN';
    var wd, mo;
    try { wd = dayPart(d, loc, 'weekday'); mo = dayPart(d, loc, 'month'); } catch (e) { return ''; }
    return wd + ', ' + d.getDate() + ' ' + mo;
  }

  function lastSyncAt() {
    var s = root.Sync;
    try { var i = s && s.info ? s.info() : null; return i && isNum(i.lastSyncAt) && i.lastSyncAt > 0 ? i.lastSyncAt : null; } catch (e) { return null; }
  }
  /* The last line of a sheet that reads this device's copy: "Updated 5 min ago". On a new phone nothing is said until the
     first whole sync has ended: "Not updated from the server yet" stood under rows that had just come, and stayed (a
     review, 22 Dec 2026). `again` draws the sheet once it has ended; the GPS events are the last of it. */
  function updatedLine(ctx, again) {
    var at = api.util.lastSyncAt();
    if (at) return W.t('shUpdated', [Kt().ago(at, ctx.now())]);
    if (ctx.arriving) ctx.arriving(again, 'gpsevents');
    return '';
  }

  /* The four weekly bars (Juice .weekly-bars): the biggest week is 44px, the rest in proportion, 4px at least; the
     newest is black, the others the track tone. */
  function barsHtml(weeks) {
    if (!weeks) return '';
    var max = 0, i;
    for (i = 0; i < weeks.length; i++) if (isNum(weeks[i]) && weeks[i] > max) max = weeks[i];
    var out = '';
    for (i = 0; i < weeks.length; i++) {
      var h = isNum(weeks[i]) && max > 0 ? Math.max(4, Math.round(weeks[i] / max * 44)) : 4;
      out += '<div class="n4-bar-col"><div class="n4-bar' + (i === weeks.length - 1 ? ' on' : '') + '" style="height:' + h + 'px"></div><span class="n4-bar-l">W' + (i + 1) + '</span></div>';
    }
    return '<div class="n4-bars" role="img" aria-label="' + esc(W.t('n4WeekBars')) + '">' + out + '</div>';
  }

  function heroHtml(f, ctx) {
    var K = Kt(), c = f.cost;
    var value = c.total === null ? '—' : lakh(c.total, 2);
    var sub = '';
    if (c.total !== null && !c.complete) sub = '<span class="n4-delta k-tone-amber">' + esc(W.t('n4NotComplete')) + '</span>';
    else if (c.dir === 'up') sub = '<span class="n4-delta k-tone-amber">' + Ic('trend', 12) + ' ' + esc(W.t('n4More', [c.pct])) + '</span>';
    else if (c.dir === 'down') sub = '<span class="n4-delta k-tone-green n4-down">' + Ic('trend', 12) + ' ' + esc(W.t('n4Less', [Math.abs(c.pct)])) + '</span>';
    else if (c.dir === 'same') sub = '<span class="n4-delta k-tone-grey">' + esc(W.t('n4Same')) + '</span>';
    var main = '<span class="n4-eyebrow">' + esc(W.t('n4Eyebrow')) + '</span>' +
      '<span class="n4-hero-v">' + esc(value) + '</span>' + sub;
    var at = lastSyncAt();
    var card = '<button type="button" class="n4-card n4-hero k-press" data-act="n4Money" data-control="today-hero"><span class="n4-hero-m">' + main + '</span>' + barsHtml(c.weeks) + '</button>';
    return card + (at ? '<p class="k-foot k-foot-hero">' + esc(W.t('n4Updated', [K.ago(at, ctx.now())])) + '</p>' : '');
  }

  function tilesHtml(f, ctx) {
    var K = Kt(), t = [];
    if (ctx.can('fleet')) {
      t.push(K.tile({ label: W.t('n4TileRoad'), value: f.onRoad === null ? '\u2014' : group(f.onRoad), unit: f.fleet === null ? '' : W.t('n4TileOf', [group(f.fleet)]), act: 'n4Tile', args: 'road', control: 'today-tiles' }));
      t.push(K.tile({ label: W.t('n4TileShop'), value: f.inShop === null ? '\u2014' : group(f.inShop), act: 'n4Tile', args: 'shop' }));
    }
    if (ctx.can('money')) t.push(K.tile({ label: W.t('n4TileOwed'), value: lakh(f.owed, 1), act: 'n4Tile', args: 'owed' }));
    if (ctx.can('fleet')) t.push(K.tile({ label: W.t('n4TileDiesel'), value: lakh(f.diesel, 1), act: 'n4Tile', args: 'diesel' }));
    return t.length ? '<div class="k-tiles">' + t.join('') + '</div>' : '';
  }

  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here and in a
     node test of one file. The owner's screens ask here. */
  function arriving(ctx, redraw) { return ctx && ctx.arriving ? ctx.arriving(redraw) : ''; }

  /* An empty list says "nothing waiting" only when all of it is known: not while the first copy is arriving, and not with
     a kind not yet read (insurance spec 2.4). Rows that are there are drawn. */
  function waitingHtml(rows, waiting) {
    var K = Kt(), N = root.NextInbox;
    if (!rows.length && waiting) return '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('n4Waiting')) + '</h2></div>' + K.skeleton(1);
    if (!rows.length) {
      return K.group({ head: { title: W.t('n4Waiting') }, rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4NothingWaiting')) + '</span>' } })] });
    }
    var tones = N ? N.TONE : {};
    return K.group({
      head: { title: W.t('n4Waiting'), link: { label: W.t('seeAll'), act: 'n4Go', args: 'inbox' } },
      rows: rows.slice(0, 3).map(function (r) {
        return K.row({ act: 'n4Item', args: r.id, dot: tones[r.chip] || 'grey', title: r.title, sub: r.why, chevron: true });
      })
    });
  }

  function summaryHtml(s, now) {
    var K = Kt();
    var body, foot = '';
    if (s.state === 'ready') {
      body = '<p class="n4-sentence">' + esc(s.text) + '</p>';
      var d = new Date(s.week + 'T00:00:00Z');
      foot = '<p class="k-foot">' + esc(W.t('n4SummaryFoot', [d.getUTCDate() + ' ' + W.t('kitMon' + d.getUTCMonth())])) + '</p>';
    } else if (s.state === 'unread') body = K.skeleton(1);
    else body = '<p class="n4-sentence k-muted">' + esc(W.t('n4NoSummary')) + '</p>';
    return '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('n4Sentence')) + '</h2></div>' +
      (s.state === 'unread' ? body : '<div class="n4-card n4-summary" data-control="today-summary">' + body + '</div>' + foot);
  }

  /* the Monday summary, here and as Inbox draws it for a reader whose home is not Today (the supervisor) */
  function summaryBlock(cache, now, coming) {
    var s = summaryOf(cache, now);
    return summaryHtml(coming && s.state === 'none' ? { state: 'unread' } : s, now);
  }

  /* WHAT HAS BEEN ASKED FOR BELONGS TO THE COPY IN MEMORY. A sign-in begins an empty one, S.cache, on the same open page
     (session.js signOut, and expire after the session's 12 hours). It was remembered for as long as the page was open, so
     after a sign-in nothing was asked for again: Today and Money said "Loading" and the Inbox had no number until the app
     was closed and opened (25 Dec 2026, in the live app). */
  var asks = { of: null, asked: {}, tracked: {} };
  function asksNow() {
    var c = (typeof S !== 'undefined' && S && S.cache) || null;
    if (asks.of !== c) asks = { of: c, asked: {}, tracked: {} };
    return asks;
  }

  /* Asks for the stores once and draws again when they are here. -> true while they are being read and one of them is not
     in memory yet: a page whose rows stand where they stand because of several stores draws grey rows until then. Drawn
     from the first of them alone, the list of buses stood by its numbers, and then went by who is in the workshop, under
     a finger on its way (small rules R6c). A read that is refused is no reason to wait: what is there is drawn, and it is
     asked for again with the next drawing. */
  function ensureLoaded(ctx, names) {
    var key = ctx.role + '|' + names.join(','), t = asksNow().asked[key];
    if (!t || t.state === 'fail') {
      var again = !!t, load = ctx.load(names);
      t = asksNow().asked[key] = { state: 'out', again: again };          // after the asking: that begins a new copy itself when another person's was open
      load.then(function () { t.state = 'in'; ctx.redraw(); }, function () { t.state = 'fail'; if (!again) ctx.redraw(); });
    }
    if (t.state !== 'out' || t.again) return false;
    var c = cacheNow();
    return names.some(function (n) { return c[n] === undefined; });
  }

  /* The same ask with its outcome kept, for a screen that draws a failure (spec 2.7): 'loading', 'ok', or 'fail' when the load was
     refused. The answer is redrawn when it comes. retry() forgets the outcome and asks again. */
  function loadTracked(ctx, names) {
    var key = ctx.role + '|' + names.join(',');
    var t = asksNow().tracked[key];
    if (!t) {
      var load = Promise.resolve(ctx.load(names));
      t = asksNow().tracked[key] = { state: 'loading' };
      load.then(function () { t.state = 'ok'; ctx.redraw(); }, function () { t.state = 'fail'; ctx.redraw(); });
    }
    return t.state;
  }
  function retry(ctx, names) {
    delete asksNow().tracked[ctx.role + '|' + names.join(',')];
    ctx.redraw();
  }

  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }

  function render(el, ctx) {
    var K = Kt(), N = root.NextInbox;
    var want = STORES.slice();
    if (N) N.stores(ctx.role).forEach(function (n) { if (want.indexOf(n) < 0) want.push(n); });
    var loadState = loadTracked(ctx, want);
    var cache = cacheNow(), now = ctx.now();
    var u = ctx.user || {};
    /* no figure while the first copy is arriving: over half the records it is a smaller number drawn as the whole one */
    var coming = arriving(ctx), f = coming ? null : figures(cache, now);
    var rows = N ? N.rows(cache, ctx.role, now, u.id, coming) : [];

    var html = '<div class="n4 n4-today">' +
      K.header({ title: W.t('today'), sub: dateLine(now), avatar: { id: u.id, name: avatarName(u) } });
    /* a load the device refused, with something still unread, is an error with a retry (spec 2.7), not a skeleton for ever */
    var whole = !N || N.whole(cache, ctx.role, now, u.id, coming), refused = !coming && loadState === 'fail';
    var errHtml = function () { return K.error({ title: W.t('n4ILoadFail'), act: 'inRetry' }); };
    if (coming) html += K.skeleton(3) + '<p class="k-foot">' + esc(coming) + '</p>';
    else if (f.missing.length) html += refused ? errHtml() : K.skeleton(3);
    else html += (ctx.can('money') ? heroHtml(f, ctx) : '') + tilesHtml(f, ctx);
    html += (!rows.length && !whole && refused && !f.missing.length ? errHtml() : waitingHtml(rows, coming || !whole)) + (ctx.can('dashboard') ? summaryBlock(cache, now, coming) : '') + '</div>';
    el.innerHTML = html;

    K.on(el, 'inRetry', function () { retry(ctx, want); });
    K.on(el, 'n4Money', function () { var M = root.NextMoney; if (M) M.show({ period: 'this' }); ctx.go('money'); });
    K.on(el, 'n4Go', function (b) { ctx.go(String(b.args)); });
    K.on(el, 'n4Tile', function (b) {
      var a = String(b.args), F = root.NextFleet, M = root.NextMoney;
      if (a === 'road') { if (F) F.show({ seg: 'buses', chip: 'road' }); ctx.go('fleet'); }
      /* "In the workshop" opens S6's workshop sheet once it is defined (checked at the tap, so the order of scripts
         does not matter); until then, and without it, the tile keeps filtering Buses to the shop. */
      else if (a === 'shop' && typeof App !== 'undefined' && App.registry().sheets.workshop) ctx.open('workshop', undefined, b);
      else if (a === 'shop') { if (F) F.show({ seg: 'buses', chip: 'shop' }); ctx.go('fleet'); }
      else if (a === 'diesel') { if (F) F.show({ seg: 'fuel' }); ctx.go('fleet'); }
      else { if (M) M.show({ period: 'this', focus: 'owed' }); ctx.go('money'); }
    });
    /* a row opens what its kind opens: the four insurance kinds their own sheet, every other kind `inboxItem` (NextInbox.openItem) */
    K.on(el, 'n4Item', function (b) {
      var id = String(b.args), r = null;
      for (var i = 0; i < rows.length; i++) if (rows[i].id === id) { r = rows[i]; break; }
      if (N && r) N.openItem(ctx, r, b); else ctx.open('inboxItem', { id: id }, b);
    });
  }

  if (typeof App !== 'undefined') {
    App.screen('today', {
      word: 'today', icon: 'today', render: render,
      controls: {
        money: { id: 'today-hero', where: 'screen' },
        fleet: { id: 'today-tiles', where: 'screen' },
        dashboard: { id: 'today-summary', where: 'screen' }
      }
    });
  }

  var api = {
    figures: figures, summaryOf: summaryOf, STORES: STORES, dateLine: dateLine, summaryBlock: summaryBlock,
    util: {
      isNum: isNum, live: live, list: list, lakh: lakh, rupees: rupees, group: group, dayKey: dayKey, weekKey: weekKey,
      sigOf: sigOf, unread: unread, bucketByBus: bucketByBus, rowsFor: rowsFor, fleetOver: fleetOver, standing: standing,
      dues: dues, billAmount: billAmount, garageOf: garageOf, avatarName: avatarName, ensureLoaded: ensureLoaded, loadTracked: loadTracked, retry: retry, cacheNow: cacheNow, lastSyncAt: lastSyncAt, updatedLine: updatedLine, arriving: arriving, dateLine: dateLine,
      COST_STORES: COST_STORES, DAY: DAY, PART_IDS: PART_IDS
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
