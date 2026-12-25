/* Saathi Next -- stock and warranty. Plain script, ES5; global NextStock. Styles: next/sheets/stock.css (prefix sk-).
 * Words: prefix sk. Test: test_next_s5.js (node, no browser) and the 360px Hindi segment check in the same file.
 * Spec: saathi-next-gaps-ui.md section 8 (S5), ux.md F12. Slice S5 of saathi-next-gaps.
 *
 * WHAT IS HERE
 *   body(ctx) / wire(el, ctx)   the Stock segment of Fleet (owner, supervisor): a search, low stock, an Under warranty row.
 *   partsGroup(ctx, q)          the mechanic's "Parts" group under My work's search.
 *   the sheet `warranty`        pieces with a supplier warranty, in warranty or ended.
 *   the slot row                counterMore "Under warranty" (viewWarranty: the storekeeper, and the others who hold it).
 *
 * THE SEARCH IS COUNTER'S. partHits() in counter.js is the one rule for "what matches a part" (name or number, case
 * ignored, nothing fuzzy), and low() the one rule for "low"; this file asks NextCounter for both and never rebuilds
 * either, so the store, the owner and the mechanic cannot be told different things about the same shelf.
 *
 * THE BOOK IS NOT THE SHELF'S TRUTH FOR A MECHANIC. A part with no number in its qty was never counted; it says
 * "Not counted yet" (Counter's own word), not "0 on the shelf", which would send someone to order against a book nobody
 * counted. Everything else is the spec: the qty and the shelf name, nothing the mechanic should not see.
 *
 * PARTS ARE LOADED ON THE FIRST SEARCH in My work, not when it opens: the mechanic's home must not pay for thousands of
 * rows it may never look at. While they load, the Parts group is one skeleton row; when they arrive the search field
 * is told to run again (its own input handler repaints only the results, so the cursor stays).
 *
 * THE FLEET EDIT IS THREE LINES in fleet.js (a segment, its label, its body case). The word `warranty` rows are
 * computed by warrantyOf(), a port of v2/screens/store.js pieceWarranty(): a piece with no months or no purchase date
 * has NO warranty recorded; it is never "ended" (v2 store.js:661; 0 of 2,384 seeded parts carry one). */
var NextStock = (function (root) {
  'use strict';

  /* ===== Words (prefix sk) ================================================================================== */

  W.register({
    skStock: { en: 'Stock', hi: 'स्टॉक' },
    skSearch: { en: 'Search parts', hi: 'पुर्ज़े खोजें' },
    skArrived: { en: 'Stock arrived', hi: 'स्टॉक आया' },
    skFirst50: { en: 'Showing the first 50. Type more to narrow it.', hi: 'पहले 50 दिखाए हैं। छाँटने के लिए और लिखिए।' },
    skNoMatch: { en: 'Nothing matches {0}', hi: '{0} से कुछ नहीं मिला' },
    skOnShelf: { en: '{0} on the shelf', hi: 'शेल्फ़ पर {0}' },
    skShelf: { en: 'Shelf {0}', hi: 'शेल्फ़ {0}' },
    skLow: { en: 'Low on the shelf', hi: 'शेल्फ़ पर कम' },
    skLowRow: { en: '{0} left, reorder at {1}', hi: '{0} बचे, {1} पर मँगाएँ' },
    skNoneLow: { en: 'Nothing is low', hi: 'कुछ कम नहीं' },
    skSeeAll: { en: 'See all {0}', hi: 'सब {0} देखें' },
    skWarranty: { en: 'Under warranty', hi: 'वारंटी में' },
    skInN: { en: '{0} in warranty', hi: '{0} वारंटी में' },
    skIn: { en: 'In warranty', hi: 'वारंटी में' },
    skEnded: { en: 'Ended', hi: 'ख़त्म' },
    skTo: { en: 'To {0}', hi: '{0} तक' },
    skEndedOn: { en: 'Ended {0}', hi: '{0} को ख़त्म' },
    skShelfPiece: { en: 'On the shelf', hi: 'शेल्फ़ पर' },
    skNoRecord: { en: '{0} pieces have no warranty recorded.', hi: '{0} पीस की वारंटी दर्ज नहीं।' },
    skNoRecord1: { en: '1 piece has no warranty recorded.', hi: '1 पीस की वारंटी दर्ज नहीं।' },
    skNone: { en: 'No piece has a warranty recorded', hi: 'किसी पीस की वारंटी दर्ज नहीं' },
    skWSearch: { en: 'Search piece, serial or bus', hi: 'पीस, सीरियल या बस खोजें' },
    skYourCards: { en: 'Your job cards', hi: 'आपके जॉब कार्ड' },
    skParts: { en: 'Parts', hi: 'पुर्ज़े' },
    skMoreParts: { en: 'Type more to see other parts', hi: 'और पुर्ज़े देखने के लिए और लिखिए' }
  });

  /* ===== Small helpers ====================================================================================== */

  var HIT_CAP = 50, LOW_CAP = 8, MECH_CAP = 8, ROW_CAP = 200, SOON_DAYS = 30;
  var DAY = 86400000;

  function arr(a) { return Array.isArray(a) ? a : []; }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function esc(s) { return root.Kit.esc(s); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function group(n) { return root.fmt ? root.fmt.groupIndian(Number(n)) : String(n); }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function loaded(names) { var c = cacheNow(); return names.every(function (n) { return Array.isArray(c[n]); }); }
  function counter() { return root.NextCounter || null; }

  function figure(p) { return group(Number(p.qty)) + (p.unit ? ' ' + p.unit : ''); }
  function mutedRow(text) { return root.Kit.row({ title: { html: '<span class="k-muted">' + esc(text) + '</span>' } }); }
  function sectionHead(title, meta) {
    return '<div class="k-section"><h2 class="k-section-t">' + esc(title) + '</h2>' + (meta !== '' && meta !== undefined ? '<span class="ct-meta">' + esc(meta) + '</span>' : '') + '</div>';
  }
  function moreBtn(act, n) {
    return '<button type="button" class="k-btn k-btn-plain n4-more" data-act="' + act + '">' + esc(W.t('shMore', [n])) + '</button>';
  }

  /* A part row, as Counter draws it: the name, where it sits, how many are on the shelf (amber at or under the reorder
     level). It opens the existing `part` sheet through the slot handler every host here already wires. */
  function isLow(p) {
    var lvl = Number(p && p.reorderLevel), q = Number(p && p.qty);
    return isNum(lvl) && lvl > 0 && isNum(q) && q <= lvl;
  }
  function shelfOf(p) { return trim(p.location || p.shelf || p.category); }
  function partRow(p) {
    var K = root.Kit, where = shelfOf(p), counted = isNum(Number(p.qty)) && p.qty !== null && p.qty !== '';
    return K.row({
      act: 'slot', args: { sheet: 'part', args: { id: String(p.id) } },
      title: String(p.name == null ? p.id : p.name),
      sub: where ? { html: '<span class="sh-wrap">' + esc(W.t('skShelf', [where])) + '</span>' } : undefined,
      right: { text: counted ? W.t('skOnShelf', [figure(p)]) : W.t('ctNotCounted'), tone: counted && isLow(p) ? 'amber' : undefined },
      icon: { name: 'box', tone: 'grey' }, chevron: true
    });
  }

  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. A part that
     is not found, a shelf with nothing low on it and a piece with no warranty may only not have come. */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }

  /* ===== Warranty =========================================================================================== */

  /* v2 pieceWarranty(): months and a purchase date, or nothing recorded. The end is the purchase date plus the months. */
  function warrantyOf(c, now) {
    var months = Number(c && c.warrantyMonths);
    var bought = c && c.boughtAt != null ? Number(c.boughtAt) : null;
    if (!isNum(months) || months <= 0 || bought === null || !isNum(bought)) return { kind: 'none', at: null };
    var d = new Date(bought);
    d.setMonth(d.getMonth() + Math.round(months));
    var end = d.getTime();
    return { kind: end >= now ? 'in' : 'ended', at: end };
  }

  /* -> { inW: [...], ended: [...], none: n } each { c, reg, end, left }. In warranty: soonest end first. Ended: latest first. */
  function warrantyRows(components, buses, now, q) {
    var regs = {}, b = arr(buses), c = arr(components), out = { inW: [], ended: [], none: 0 }, i, w, r, needle = trim(q).toLowerCase();
    for (i = 0; i < b.length; i++) if (b[i] && b[i].id != null) regs[String(b[i].id)] = String(b[i].regNo || b[i].id);
    for (i = 0; i < c.length; i++) {
      if (!c[i] || c[i]._deleted) continue;
      w = warrantyOf(c[i], now);
      if (w.kind === 'none') { out.none++; continue; }
      r = c[i].busId != null && c[i].busId !== '' ? (regs[String(c[i].busId)] || '') : '';
      if (needle && [c[i].label, c[i].id, c[i].serial, c[i].kind, r, c[i].position].join(' ').toLowerCase().indexOf(needle) < 0) continue;
      (w.kind === 'in' ? out.inW : out.ended).push({ c: c[i], reg: r, end: w.at });
    }
    out.inW.sort(function (x, y) { return x.end - y.end; });
    out.ended.sort(function (x, y) { return y.end - x.end; });
    return out;
  }

  /* The count the Stock row shows must not depend on a search: all pieces, no query. */
  function inWarrantyCount(components, now) {
    var n = 0, c = arr(components), i;
    for (i = 0; i < c.length; i++) if (c[i] && !c[i]._deleted && warrantyOf(c[i], now).kind === 'in') n++;
    return n;
  }

  function dateWords(ms, now, withYear) {
    return root.Kit.day(ms, withYear || new Date(ms).getFullYear() !== new Date(now).getFullYear());
  }

  function pieceOpens() { var a = root.App; return !!(a && a.registry && a.registry().sheets.gpPiece); }

  function warrantyRow(x, now, ended) {
    var K = root.Kit, c = x.c, title = String(c.label || c.id) + (c.serial ? ' · ' + c.serial : '');
    var sub = c.busId != null && c.busId !== '' ? [x.reg, c.position ? String(c.position) : ''].filter(function (s) { return !!s; }).join(' · ') : W.t('skShelfPiece');
    var left = Math.ceil((x.end - now) / DAY);
    var o = {
      icon: { name: 'shield', tone: 'grey' }, title: title,
      sub: { html: '<span class="sh-wrap">' + esc(sub) + '</span>' },
      right: ended ? { text: W.t('skEndedOn', [dateWords(x.end, now)]), tone: 'grey' }
        : { text: W.t('skTo', [dateWords(x.end, now, true)]), tone: left <= SOON_DAYS ? 'amber' : 'green' }
    };
    if (pieceOpens()) { o.act = 'slot'; o.args = { sheet: 'gpPiece', args: { id: String(c.id) } }; o.chevron = true; }
    return K.row(o);
  }

  var wui = { chip: 'in', q: '', limit: ROW_CAP, draw: null };
  /* the open sheet, drawn again as it is: with its chip and what is typed in its box */
  function warrantyAgain() { if (wui.draw) wui.draw(); }

  function warrantyList(ctx) {
    var K = root.Kit, now = ctx.now(), cache = cacheNow(), coming = arriving(ctx, warrantyAgain);
    var all = warrantyRows(cache.components, cache.buses, now, '');
    var res = wui.q ? warrantyRows(cache.components, cache.buses, now, wui.q) : all;
    var ended = wui.chip === 'ended', rows = ended ? res.ended : res.inW, shown = rows.slice(0, wui.limit), out = '';
    if (!rows.length && coming) return K.skeleton(3);
    if (!all.inW.length && !all.ended.length) return K.empty({ icon: 'shield', title: W.t('skNone') });
    out += rows.length ? K.group({ rows: shown.map(function (x) { return warrantyRow(x, now, ended); }) })
      : K.group({ rows: [mutedRow(W.t('skNoMatch', [trim(wui.q)]))] });
    if (rows.length > shown.length) out += moreBtn('skWMore', rows.length - shown.length);
    if (all.none && !coming) out += '<p class="k-foot">' + esc(all.none === 1 ? W.t('skNoRecord1') : W.t('skNoRecord', [group(all.none)])) + '</p>';
    return out;
  }

  function warrantyBody(ctx) {
    var K = root.Kit, now = ctx.now(), cache = cacheNow();
    if (!loaded(['components', 'buses'])) return K.skeleton(3);
    var all = warrantyRows(cache.components, cache.buses, now, ''), coming = arriving(ctx, warrantyAgain);
    return K.chips({ id: 'skW', on: wui.chip, items: [
      { id: 'in', label: W.t('skIn'), count: coming ? undefined : all.inW.length },
      { id: 'ended', label: W.t('skEnded'), count: coming ? undefined : all.ended.length }] }) +
      K.search({ id: 'sk-wq', placeholder: W.t('skWSearch') }) + '<div id="sk-wl">' + warrantyList(ctx) + '</div>';
  }

  function warrantySpec(args, ctx) {
    var K = root.Kit;
    if (!ctx.can('viewWarranty')) {
      return { name: 'warranty', title: W.t('skWarranty'), detent: 'large', body: K.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
    }
    wui.chip = 'in'; wui.q = ''; wui.limit = ROW_CAP; wui.draw = null;
    function sub() { return arriving(ctx, warrantyAgain) || (loaded(['components']) ? W.t('skInN', [inWarrantyCount(cacheNow().components, ctx.now())]) : undefined); }
    return {
      name: 'warranty', title: W.t('skWarranty'), sub: sub(), detent: 'large',
      body: '<div data-control="warranty-list">' + warrantyBody(ctx) + '</div>',
      onOpen: function (h) {
        function draw() {
          var box = h.el.querySelector('[data-control="warranty-list"]');
          if (box) box.innerHTML = warrantyBody(ctx);
          var q = h.el.querySelector('#sk-wq'), s = h.el.querySelector('.k-sheet-sub');
          if (q) q.value = wui.q;
          if (s) s.textContent = sub() || '';
        }
        wui.draw = draw;
        function inList() { var l = h.el.querySelector('#sk-wl'); if (l) l.innerHTML = warrantyList(ctx); }
        Promise.resolve(ctx.load(['components', 'buses'])).then(draw, draw);
        K.on(h.el, 'slot', function (b) { var a = b.args || {}; ctx.open(a.sheet, a.args, b); });
        K.on(h.el, 'skW', function (b) { wui.chip = String(b.args) === 'ended' ? 'ended' : 'in'; wui.limit = ROW_CAP; draw(); });
        K.on(h.el, 'skWMore', function () { wui.limit += ROW_CAP; inList(); });
        h.el.addEventListener('input', function (ev) {
          if (!ev.target || ev.target.id !== 'sk-wq') return;
          wui.q = ev.target.value; wui.limit = ROW_CAP; inList();
        });
      }
    };
  }

  /* ===== The Stock segment ================================================================================== */

  var STOCK_STORES = ['parts', 'components', 'buses'];
  var ui = { q: '', key: null, ready: false, failed: false };

  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensure(ctx) {
    var key = (ctx.user && ctx.user.id) || '';
    /* of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow), the same person's too */
    if (ui.key === key && ui.of === copyNow()) return;
    ui.key = key; ui.of = copyNow(); ui.failed = false; ui.ready = loaded(STOCK_STORES);
    if (ui.ready) return;
    var load = Promise.resolve(ctx.load(STOCK_STORES)), mine = ui.of = copyNow();      // after the asking: that begins a new copy itself when another person's was open
    load.then(function () { if (ui.of !== mine) return; ui.ready = true; ui.failed = false; ctx.redraw(); },
      function () { if (ui.of !== mine) return; ui.failed = true; ui.ready = true; ctx.redraw(); });
  }

  function resultsHtml(ctx) {
    var K = root.Kit, C = counter(), cache = cacheNow(), q = trim(ui.q), out = '', coming = arriving(ctx);
    if (!ui.ready) return K.skeleton(3);
    if (ui.failed) return K.error({ title: W.t('shCouldNot', [W.t('skStock')]), act: 'skRetry' });
    if (q) {
      var hits = C ? C.partHits(cache.parts, q, HIT_CAP + 1) : [];
      if (!hits.length) return coming ? K.skeleton(3) : K.group({ rows: [mutedRow(W.t('skNoMatch', [q]))] });
      out = K.group({ rows: hits.slice(0, HIT_CAP).map(partRow) });
      if (hits.length > HIT_CAP) out += '<p class="k-foot">' + esc(W.t('skFirst50')) + '</p>';
      return out;
    }
    var lows = C ? C.low(cache.parts) : [];
    out += sectionHead(W.t('skLow'), coming || (lows.length ? String(lows.length) : ''));
    if (lows.length) {
      var rows = lows.slice(0, LOW_CAP).map(function (p) {
        return K.row({ act: 'slot', args: { sheet: 'part', args: { id: String(p.id) } }, dot: 'amber', title: String(p.name == null ? p.id : p.name),
          right: { text: W.t('skLowRow', [figure(p), group(Number(p.reorderLevel))]), tone: 'amber' } });
      });
      if (lows.length > LOW_CAP) rows.push(K.row({ act: 'skLowAll', title: coming ? W.t('seeAll') : W.t('skSeeAll', [lows.length]), chevron: true }));
      out += K.group({ rows: rows });
    } else out += coming ? K.skeleton(2) : K.group({ rows: [mutedRow(W.t('skNoneLow'))] });
    if (ctx.can('viewWarranty')) {
      out += K.group({ rows: [K.row({ act: 'skWarranty', icon: { name: 'shield', tone: 'grey' }, title: W.t('skWarranty'),
        right: coming ? '' : String(inWarrantyCount(cache.components, ctx.now())), chevron: true, control: 'stock-warranty' })] });
    }
    return out;
  }

  /* Fleet draws this inside <div data-control="fleet-stock">. The + is the Counter's own "Stock arrived", for the people
     who hold receiveStock; without it the search box has the row to itself. */
  function body(ctx) {
    var K = root.Kit;
    ensure(ctx);
    var plus = ctx.can('receiveStock')
      ? '<button type="button" class="sh-plus" data-act="skIn" data-control="stock-in" aria-label="' + esc(W.t('skArrived')) + '">' + root.Icon('plus', 18) + '</button>' : '';
    return '<div class="sh-tool">' + K.search({ id: 'sk-q', placeholder: W.t('skSearch') }) + plus + '</div>' +
      '<div id="sk-res">' + resultsHtml(ctx) + '</div>' + doorsHtml(ctx);
  }

  /* The store's other doors, for whoever holds the capability behind each (Counter's own sheets, Counter's own words):
     v2 let an owner or supervisor walk up to the store screen and issue a part, count a shelf, open the bills; Next's
     Counter is the storekeeper's home only, so without these a supervisor could issue only from an Inbox request. */
  function doorsHtml(ctx) {
    var K = root.Kit, rows = [];
    if (ctx.can('issuePart')) rows.push(K.row({ act: 'skIssue', title: W.t('issueAPart'), icon: { name: 'issue', tone: 'grey' }, chevron: true, control: 'stock-issue' }));
    if (ctx.can('viewStore')) rows.push(K.row({ act: 'skCount', title: W.t('ctCountShelf'), icon: { name: 'box', tone: 'grey' }, chevron: true, control: 'stock-count' }));
    if (ctx.can('bills')) rows.push(K.row({ act: 'skBills', title: W.t('ctBills'), icon: { name: 'receipt', tone: 'grey' }, chevron: true, control: 'stock-bills' }));
    return rows.length ? K.group({ rows: rows }) : '';
  }

  /* Wired on every paint of the segment (Fleet replaces the body's markup, so the old listeners went with it). Typing
     repaints only #sk-res, so the field keeps its cursor. */
  function wire(el, ctx) {
    var K = root.Kit, box = el.querySelector('#sk-q');
    if (box) {
      box.value = ui.q;
      box.addEventListener('input', function () {
        ui.q = box.value;
        var r = el.querySelector('#sk-res');
        if (r) r.innerHTML = resultsHtml(ctx);
      });
    }
    K.on(el, 'skIn', function (b) { ctx.open('stockIn', undefined, b); });
    K.on(el, 'skIssue', function (b) { ctx.open('issue', undefined, b); });
    K.on(el, 'skCount', function (b) { ctx.open('countShelf', undefined, b); });
    K.on(el, 'skBills', function (b) { ctx.open('bills', undefined, b); });
    K.on(el, 'skLowAll', function (b) { ctx.open('ctLow', undefined, b); });
    K.on(el, 'skWarranty', function (b) { ctx.open('warranty', undefined, b); });
    K.on(el, 'skRetry', function () { ui.key = null; ctx.redraw(); });
  }

  /* ===== Mechanic: Parts under My work's search ============================================================= */

  var asked = false, askedOf = null;           // of this copy in memory, as above
  function partsGroup(ctx, q) {
    var K = root.Kit, C = counter(), n = trim(q);
    if (!ctx || !ctx.can('viewStore') || n.length < 2) return '';
    var head = '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('skParts')) + '</h2></div>';
    if (!loaded(['parts'])) {
      if (!asked || askedOf !== copyNow()) {
        asked = true;
        /* the field's own input handler repaints the results and keeps the cursor; a full redraw would drop it */
        var again = function () {
          var f = root.document && root.document.getElementById && root.document.getElementById('fl-mw-q');
          if (f && typeof root.Event === 'function') f.dispatchEvent(new root.Event('input', { bubbles: true })); else ctx.redraw();
        };
        var load = Promise.resolve(ctx.load(['parts']));
        askedOf = copyNow();
        load.then(again, function () { asked = false; again(); });
      }
      return head + K.skeleton(1);
    }
    var hits = C ? C.partHits(cacheNow().parts, n, MECH_CAP + 1) : [];
    if (!hits.length) return head + (arriving(ctx) ? K.skeleton(1) : K.group({ rows: [mutedRow(W.t('skNoMatch', [n]))] }));
    var rows = hits.slice(0, MECH_CAP).map(partRow);
    if (hits.length > MECH_CAP) rows.push(mutedRow(W.t('skMoreParts')));
    return head + K.group({ rows: rows });
  }

  /* ===== Registration ======================================================================================= */

  /* The control declarations ride on `warranty`, the one sheet this slice owns, because the places that draw them are
     other slices' files: viewStore is gated in Fleet's Stock segment and in My work's search (both reach `part`), and
     viewWarranty here. test_next_caps.js reads every sheet's controls for every role. */
  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('warranty', warrantySpec, {
      viewWarranty: { id: 'warranty-list', where: 'sheet:warranty' },
      viewStore: { id: 'fleet-stock', where: 'screen' }
    });
    if (App.slot) {
      App.slot('counterMore', {
        cap: 'viewWarranty', sheet: 'warranty', icon: 'shield', order: 50, control: 'counter-warranty',
        title: function () { return W.t('skWarranty'); }
      });
    }
  }

  var api = {
    body: body, wire: wire, partsGroup: partsGroup, warrantyOf: warrantyOf, warrantyRows: warrantyRows,
    inWarrantyCount: inWarrantyCount, partRow: partRow, _reset: function () { ui = { q: '', key: null, ready: false, failed: false }; asked = false; wui = { chip: 'in', q: '', limit: ROW_CAP }; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
