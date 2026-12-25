/* Saathi Next -- the suppliers and what each is owed. Plain script, ES5; global NextSuppliers, the sheets `suppliers` and
 * `supplier`. Words: prefix sp. No styles of its own (sheets.css sh-, counter.css ct- and me-text, floor.css fl-).
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 12, UX P6. Tests: test_next_suppliers.js (node),
 * test_next_supply_browser.js (Chrome).
 *
 * WHAT IS BUILT. The list (from the Counter's "More" and Money's Owed), one supplier (from the list and from a bill), and
 * two steps inside the supplier: a bill, which is the bill sheet's own body and its own "Mark paid" (counter.js), and
 * "Correct the details".
 *
 * WHICH BILL IS WHOSE. A bill belongs to the supplier whose id it carries. One without an id, or with the id of nobody
 * on the list, belongs to the supplier whose name is written on it, by the counter's rule (NextCounter.vendorOf). One
 * that names nobody is counted in the foot of the list and not hidden.
 *
 * THREE THINGS IT DOES NOT DO
 *   - It draws no sum over the suppliers. The storekeeper works with this list, and what the company owes altogether is
 *     on the owner's Money.
 *   - It never writes a supplier's name. Old bills find their supplier by it, so a name changed here would take their
 *     dues away. The details written are the phone, the GSTIN, the city and the notes.
 *   - A bill whose amount cannot be read makes its supplier's figure a dash, as on Money: a smaller sum that looks whole
 *     would be believed.
 *
 * The dues are worked out in one pass over the bills, once for the lists as they are (indexOf below), not once a row and
 * not again for a letter typed in the search. */
var NextSuppliers = (function (root) {
  'use strict';

  W.register({
    spTitle: { en: 'Suppliers', hi: 'सप्लायर' },
    spBy: { en: 'By supplier', hi: 'सप्लायर के हिसाब से' },
    spSearch: { en: 'Name, city, phone or GSTIN', hi: 'नाम, शहर, फ़ोन या GSTIN' },
    spNothingHead: { en: 'Nothing owed', hi: 'कुछ बकाया नहीं' },
    spUnpaidN: { en: '{0} bills unpaid', hi: '{0} बिल बाकी' },
    spUnpaidOne: { en: '1 bill unpaid', hi: '1 बिल बाकी' },
    spUnlinked: { en: '{0} unpaid bills name a supplier who is not on this list.', hi: '{0} बाकी बिलों पर ऐसे सप्लायर का नाम है जो इस सूची में नहीं है।' },
    spUnlinkedOne: { en: '1 unpaid bill names a supplier who is not on this list.', hi: '1 बाकी बिल पर ऐसे सप्लायर का नाम है जो इस सूची में नहीं है।' },
    spNone: { en: 'No suppliers yet', hi: 'अभी कोई सप्लायर नहीं' },
    spNoneSub: { en: 'A supplier is added with its first bill.', hi: 'पहले बिल के साथ सप्लायर जुड़ता है।' },
    spWhat: { en: 'the suppliers', hi: 'सप्लायर' },
    spWhatOne: { en: 'the supplier', hi: 'सप्लायर' },
    spCall: { en: 'Call {0}', hi: '{0} को फ़ोन कीजिए' },
    spPhone: { en: 'Phone', hi: 'फ़ोन' },
    spGstin: { en: 'GSTIN', hi: 'GSTIN' },
    spCity: { en: 'City', hi: 'शहर' },
    spNotes: { en: 'Notes', hi: 'नोट' },
    spKind: { en: 'Supplies', hi: 'क्या देता है' },
    spKindParts: { en: 'Parts', hi: 'पुर्ज़े' },
    spKindRepair: { en: 'Repair work', hi: 'मरम्मत' },
    spFix: { en: 'Correct the details', hi: 'जानकारी ठीक कीजिए' },
    spOldest: { en: 'Oldest', hi: 'सबसे पुराना' },
    spDays: { en: '{0} days', hi: '{0} दिन' },
    spDayOne: { en: '1 day', hi: '1 दिन' },
    spBillNo: { en: 'Bill {0}', hi: 'बिल {0}' },
    spNoBillNo: { en: 'No bill number', hi: 'बिल नंबर नहीं' },
    spNoBills: { en: 'No bills yet', hi: 'अभी कोई बिल नहीं' },
    spNotOnList: { en: 'This name is not on the supplier list.', hi: 'यह नाम सप्लायर सूची में नहीं है।' },
    spFixSave: { en: 'Save the details', hi: 'जानकारी दर्ज कीजिए' },
    spNoChange: { en: 'Nothing has changed.', hi: 'कुछ नहीं बदला।' },
    spBadGstin: { en: 'A GSTIN has 15 letters and numbers.', hi: 'GSTIN में 15 अक्षर और अंक होते हैं।' },
    spBadPhone: { en: 'A phone number has at least 10 digits.', hi: 'फ़ोन नंबर में कम से कम 10 अंक होते हैं।' },
    spFixSaved: { en: 'Details saved', hi: 'जानकारी दर्ज हुई' },
    spGone: { en: 'This supplier is no longer on the list.', hi: 'यह सप्लायर अब सूची में नहीं है।' }
  });

  var DAY = 86400000, LATE = 30, CAP = 200, SOON = 1500;
  var STORES = ['vendors', 'purchases'];
  var FIELDS = ['phone', 'gstin', 'city', 'notes'];      // all that is ever written to a supplier here

  function K() { return root.Kit; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function text(v) { return v === null || v === undefined || typeof v === 'object' ? '' : String(v).replace(/^\s+|\s+$/g, ''); }
  /* a name as the counter tells it from another (counter.js sameName): its case and the number of its spaces say nothing */
  function low(v) { return text(v).toLowerCase().replace(/\s+/g, ' '); }
  function arr(l) { return Array.isArray(l) ? l : []; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function loaded() { var c = cacheNow(); return STORES.every(function (n) { return Array.isArray(c[n]); }); }
  /* A read that failed leaves an empty list and the store's name (v2/cache.js unread). */
  function unread() {
    var C = root.Cache;
    try { return !!(C && C.unread && C.unread().some(function (n) { return STORES.indexOf(n) >= 0; })); } catch (e) { return false; }
  }
  function money(v) { return root.NextToday.util.rupees(v); }      // a dash for what is no number

  /* ===== Pure rules (tested in node) ======================================================================= */

  /* A Hindi keyboard types its own digits. */
  function latin(s) { return text(s).replace(/[\u0966-\u096f]/g, function (c) { return String(c.charCodeAt(0) - 0x966); }); }
  function digits(s) { return latin(s).replace(/\D/g, ''); }
  function compact(s) { return latin(s).toUpperCase().replace(/[^0-9A-Z]/g, ''); }

  function amountOf(b) { return root.NextToday.util.billAmount(b); }
  function paid(b) { return b.paymentStatus === 'paid'; }
  function ageDays(at, now) { return Math.max(0, Math.floor((now - at) / DAY)); }
  function daysText(n) { return n === 1 ? tt('spDayOne') : tt('spDays', [n]); }

  /* Who a bill belongs to: finder(vendors)(bill) -> the supplier, or null. The names are the counter's: trimmed, any case,
     of two with one name the one with the bill's GST number, else the first on the list. */
  function finder(vendors) {
    var byId = Object.create(null), byName = Object.create(null);
    arr(vendors).forEach(function (v) {
      if (!v || v._deleted || v.id === null || v.id === undefined) return;
      byId[String(v.id)] = v;
      var n = low(v.name), no = n && compact(v.gstin);
      if (n && !byName[n]) byName[n] = v;
      if (no && !byName[n + '\n' + no]) byName[n + '\n' + no] = v;
    });
    return function (b) {
      return (text(b.vendorId) && byId[text(b.vendorId)]) || (b.gstin && byName[low(b.supplier) + '\n' + compact(b.gstin)]) || byName[low(b.supplier)] || null;
    };
  }

  /* What some bills come to: { n, owed, oldest } of the unpaid ones. owed is null when an amount cannot be read. */
  function blank() { return { n: 0, owed: 0, oldest: null }; }
  function add(d, b) {
    var a = amountOf(b), at = num(b.at);
    d.n++;
    d.owed = d.owed === null || a === null ? null : d.owed + a;
    if (at !== null && (d.oldest === null || at < d.oldest)) d.oldest = at;
  }

  function nameOf(v) { return text(v.name) || String(v.id); }
  function byName(a, b) { return a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1); }

  /* The whole list, worked out once: every supplier with its dues and the text a search looks in, the most owed first,
     then the ones owed nothing, A to Z; and how many unpaid bills name nobody. */
  function indexOf(vendors, purchases) {
    var of = finder(vendors), dues = Object.create(null), loose = 0;
    arr(purchases).forEach(function (b) {
      if (!b || b._deleted || paid(b)) return;
      var v = of(b);
      if (!v) { loose++; return; }
      add(dues[String(v.id)] || (dues[String(v.id)] = blank()), b);
    });
    var all = arr(vendors).filter(function (v) { return v && !v._deleted && v.id !== null && v.id !== undefined; }).map(function (v) {
      var id = String(v.id), name = nameOf(v);
      return { id: id, name: name, city: text(v.city), due: dues[id] || blank(), words: low(name + ' ' + text(v.city)), phone: digits(v.phone), gstin: compact(v.gstin) };
    });
    var owed = all.filter(function (r) { return r.due.n > 0; }), none = all.filter(function (r) { return !r.due.n; });
    owed.sort(function (a, b) {
      if (a.due.owed === null || b.due.owed === null) return (a.due.owed === null ? 1 : 0) - (b.due.owed === null ? 1 : 0) || byName(a, b);
      return b.due.owed - a.due.owed || byName(a, b);
    });
    none.sort(byName);
    return { owed: owed, none: none, loose: loose };
  }

  /* What a search finds: every word in the name and the city; or the number's digits, the last ten of a number typed with
     its country code or its 0; or the GSTIN. Letters alone look in the GSTIN only from five on, or every short name typed
     would bring suppliers whose GSTIN happens to have those letters. */
  function matcher(q) {
    var ws = low(q).split(/\s+/).filter(Boolean), d = digits(q), g = compact(q);
    var asPhone = d.length >= 3 && /^[\d\s+().-]+$/.test(latin(q)) ? (d.length > 10 ? d.slice(-10) : d) : '';
    var asGstin = g.length >= 5 || (g.length >= 2 && /\d/.test(g)) ? g : '';
    return function (r) {
      return ws.every(function (w) { return r.words.indexOf(w) >= 0; }) || (!!asPhone && r.phone.indexOf(asPhone) >= 0) || (!!asGstin && r.gstin.indexOf(asGstin) >= 0);
    };
  }

  /* One supplier's bills: the unpaid ones, oldest first, then the paid ones, newest first. `v` null: the bills that carry
     this name and belong to nobody on the list. */
  function billsOf(vendors, purchases, v, name) {
    var of = finder(vendors), want = low(name);
    var mine = arr(purchases).filter(function (b) {
      if (!b || b._deleted) return false;
      var o = of(b);
      return v ? !!o && String(o.id) === String(v.id) : !o && low(b.supplier) === want;
    });
    function at(b) { return num(b.at); }
    function order(dir) {
      return function (a, b) {
        var x = at(a), y = at(b);
        if (x !== y) { if (x === null) return 1; if (y === null) return -1; return (x - y) * dir; }
        return String(a.id) < String(b.id) ? -1 : 1;
      };
    }
    return mine.filter(function (b) { return !paid(b); }).sort(order(1)).concat(mine.filter(paid).sort(order(-1)));
  }

  /* The number the phone dials: the first one written, with its +. '' for what is too short to be one. */
  function dialOf(phone) {
    var one = latin(phone).split(/[,;\/\n]/).map(function (p) { return p.replace(/^\s+|\s+$/g, ''); }).filter(function (p) { return digits(p).length >= 6; })[0] || '';
    return one ? (one[0] === '+' ? '+' : '') + digits(one) : '';
  }

  function detailsOf(v) { var o = {}; FIELDS.forEach(function (f) { o[f] = text(v && v[f]); }); return o; }
  /* The details typed, against those the form began with: `set` the changed ones, as they are stored; `bad` the word for
     each that cannot be. An empty box clears the value. What was there before and was not touched is not judged. */
  function readDetails(f, base) {
    var set = {}, bad = {};
    FIELDS.forEach(function (k) { if (text(f[k]) !== base[k]) set[k] = k === 'gstin' ? compact(f[k]) : text(f[k]); });
    if (set.gstin && set.gstin.length !== 15) bad.gstin = 'spBadGstin';
    if (set.phone && digits(set.phone).length < 10) bad.phone = 'spBadPhone';
    if (set.gstin === base.gstin) delete set.gstin;      // typed again with its spaces
    return { set: set, bad: bad };
  }

  /* ===== Drawing =========================================================================================== */

  function muted(s) { return '<span class="k-muted">' + esc(s) + '</span>'; }
  function mutedRow(s) { return K().row({ title: { html: muted(s) } }); }
  function wrap(s) { return { html: '<span class="sh-wrap">' + esc(s) + '</span>' }; }
  function dayText(at, now) { return num(at) === null ? '' : K().day(at, new Date(at).getFullYear() !== new Date(now).getFullYear()); }
  function footLine(s) { return '<p class="k-foot">' + esc(s) + '</p>'; }
  function updated(ctx, again) { var s = root.NextToday.util.updatedLine(ctx, again); return s ? footLine(s) : ''; }
  function moreButton(left, act) { return '<button type="button" class="k-btn k-btn-plain n4-more" data-act="' + act + '">' + esc(tt('shMore', [Math.min(CAP, left)])) + '</button>'; }
  function lock(name, title) { return { name: name, title: title, detent: 'medium', body: K().empty({ icon: 'lock', title: tt('shNoOpen'), sub: tt('shAsk') }) }; }

  function rowHtml(r, now, bare) {
    var o = { act: 'spOpen', args: r.id, title: r.name, chevron: true }, sub = [r.city];
    if (r.due.n && !bare) {
      sub.push(r.due.n === 1 ? tt('spUnpaidOne') : tt('spUnpaidN', [r.due.n]));
      o.right = { text: money(r.due.owed), tone: r.due.oldest !== null && ageDays(r.due.oldest, now) > LATE ? 'red' : undefined };
    }
    sub = sub.filter(Boolean).join(' \u00b7 ');
    if (sub) o.sub = wrap(sub);
    return K().row(o);
  }

  /* Under the search box. `coming`: the first copy of the records is still arriving (app.js ctx.arriving), so the names
     that have come are drawn, and nothing is said of what anybody is owed, or is not. */
  function listHtml(ix, q, limit, now, coming, foot) {
    var KT = K(), hit = text(q) ? matcher(q) : function () { return true; };
    if (coming) {
      var some = ix.owed.concat(ix.none).filter(hit).sort(byName).slice(0, limit);
      return some.length ? KT.group({ rows: some.map(function (r) { return rowHtml(r, now, true); }).concat([mutedRow(coming)]) }) : KT.skeleton(5);
    }
    if (ix.loose) foot += footLine(ix.loose === 1 ? tt('spUnlinkedOne') : tt('spUnlinked', [ix.loose]));
    if (!ix.owed.length && !ix.none.length) return KT.empty({ icon: 'people', title: tt('spNone'), sub: tt('spNoneSub') }) + foot;
    var owed = ix.owed.filter(hit), none = ix.none.filter(hit), n = owed.length + none.length;
    if (!n) return footLine(tt('shNothing', [text(q)])) + foot;
    var a = owed.slice(0, limit), b = none.slice(0, limit - a.length), out = '';
    if (a.length) out += KT.group({ head: tt('n4MOwed'), rows: a.map(function (r) { return rowHtml(r, now); }) });
    if (b.length) out += KT.group({ head: tt('spNothingHead'), rows: b.map(function (r) { return rowHtml(r, now); }) });
    if (n > limit) out += moreButton(n - limit, 'spMore');
    return out + foot;
  }

  function suppliersSpec(args, ctx) {
    var KT = K();
    if (!ctx.can('bills')) return lock('suppliers', tt('spTitle'));
    var q = '', limit = CAP, failed = false, el = null, first = null, ix = null, from = [];
    /* Worked out again only when one of the two lists is another list: a write or a sync puts a new one in the cache. */
    function index() {
      var c = cacheNow();
      if (!ix || from[0] !== c.vendors || from[1] !== c.purchases) { from = [c.vendors, c.purchases]; ix = indexOf(c.vendors, c.purchases); }
      return ix;
    }
    function region() {
      if (failed || (loaded() && unread())) return KT.error({ title: tt('shCouldNot', [tt('spWhat')]), act: 'spRetry' });
      if (!loaded()) return KT.skeleton(5);
      return listHtml(index(), q, limit, ctx.now(), ctx.arriving ? ctx.arriving(draw) : '', updated(ctx, draw));
    }
    function draw() { var n = el && el.querySelector('[data-sp-list]'); if (n) KT.renew(n, region()); }
    function load() { Promise.resolve(ctx.load(STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); }); }
    first = region();
    return {
      name: 'suppliers', title: tt('spTitle'), detent: 'large',
      body: KT.search({ id: 'sp-q', placeholder: tt('spSearch') }) + '<div data-sp-list data-control="suppliers-list">' + first + '</div>', fresh: draw,
      /* On the desk this runs again each time a supplier closes back onto the list: the box, the rows and the figures come
         from here, not from the body it had at first. */
      onOpen: function (h) {
        el = h.el;
        var n = el.querySelector('[data-sp-list]'), box = el.querySelector('#sp-q');
        if (box) {
          box.value = q;
          box.addEventListener('input', function () { q = box.value; limit = CAP; draw(); });
        }
        KT.on(el, 'spOpen', function (b) { ctx.open('supplier', { id: String(b.args) }, b); });
        KT.on(el, 'spMore', function () { limit += CAP; draw(); });
        KT.on(el, 'spRetry', function () { failed = false; if (n) KT.renew(n, KT.skeleton(5)); load(); });
        if (first === null) draw(); else KT.said(n, first);
        first = null;
        if (!loaded()) load();
      }
    };
  }

  /* ===== One supplier ====================================================================================== */

  /* A phone or a tablet dials. On a PC, the desk or not, a tel: link opens a "pick an app" box: the number is there to read. */
  function dials(ctx) {
    if (ctx.desk) return false;
    try { return !root.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return true; }
  }

  function detailsHtml(v, ctx) {
    var KT = K(), d = detailsOf(v), rows = [], tel = dialOf(d.phone), none = { html: muted(tt('shNotRecorded')) };
    if (d.phone) {
      rows.push(tel && dials(ctx)
        ? KT.row({ act: 'spCall', args: tel, icon: { name: 'phone', tone: 'grey' }, title: { html: '<span class="k-vh">' + esc(tt('spCall', [nameOf(v)])) + ' </span>' + esc(d.phone) }, chevron: true })
        : KT.row({ icon: { name: 'phone', tone: 'grey' }, title: d.phone }));
    } else rows.push(KT.row({ title: tt('spPhone'), right: none }));
    rows.push(KT.row({ title: tt('spCity'), right: d.city ? { text: d.city } : none }));
    rows.push(KT.row({ title: tt('spGstin'), right: d.gstin ? { text: d.gstin } : none }));
    rows.push(d.notes ? KT.row({ title: tt('spNotes'), sub: wrap(d.notes) }) : KT.row({ title: tt('spNotes'), right: none }));
    rows.push(KT.row({ title: tt('spKind'), right: { text: tt(v.isRepairVendor === true ? 'spKindRepair' : 'spKindParts') } }));
    if (ctx.can('addPurchase')) rows.push(KT.row({ act: 'spFix', title: { html: '<span class="fl-tinttext">' + esc(tt('spFix')) + '</span>' }, chevron: true, control: 'supplier-fix' }));
    return KT.group({ rows: rows });
  }

  function unpaidHtml(bills, now, coming) {
    var KT = K(), due = blank();
    bills.forEach(function (b) { if (!paid(b)) add(due, b); });
    if (coming) return KT.group({ head: tt('ctUnpaid'), rows: [mutedRow(coming)] });
    if (!due.n) return KT.group({ head: tt('ctUnpaid'), rows: [mutedRow(tt('spNothingHead'))] });
    var old = due.oldest === null ? null : ageDays(due.oldest, now);
    return KT.group({ head: tt('ctUnpaid'), rows: [
      KT.row({ title: tt('ctTotal'), right: { text: money(due.owed) } }),
      KT.row({ title: tt('ctBills'), right: { text: String(due.n) } }),
      KT.row({ title: tt('spOldest'), right: { text: old === null ? '\u2014' : daysText(old), tone: old !== null && old > LATE ? 'red' : undefined } })
    ] });
  }

  function pendingOf() {
    var Sy = root.Sync;
    try { return (Sy && Sy.pendingIds ? Sy.pendingIds('purchases') : []).map(String); } catch (e) { return []; }
  }
  function billsHtml(bills, limit, now, coming) {
    var KT = K(), waits = pendingOf();
    var rows = bills.slice(0, limit).map(function (b) {
      var p = paid(b), no = text(b.billNo);
      return KT.row({ act: 'spBill', args: String(b.id), title: no ? tt('spBillNo', [no]) : tt('spNoBillNo'),
        sub: wrap([dayText(b.at, now), waits.indexOf(String(b.id)) >= 0 ? tt('shNotSent') : ''].filter(Boolean).join(' \u00b7 ')),
        right: { html: '<span class="ct-amt">' + esc(money(amountOf(b))) + '</span> ' + KT.badge(tt(p ? 'ctPaid' : 'ctUnpaid'), p ? 'green' : 'orange') }, chevron: true });
    });
    if (coming) rows.push(mutedRow(coming));
    else if (!rows.length) rows.push(mutedRow(tt('spNoBills')));
    return '<div data-control="supplier-bills">' + KT.group({ head: tt('ctBills'), rows: rows }) + (bills.length > limit ? moreButton(bills.length - limit, 'spMore') : '') + '</div>';
  }

  function supplierSpec(args, ctx) {
    var KT = K(), a = args || {}, id = text(a.id), name = text(a.name);
    if (!ctx.can('bills')) return lock('supplier', tt('ctSupplier'));
    var limit = CAP, failed = false, hh = null, step = null, fix = null, busy = false, again = false, timer = 0;

    /* a bill hands on both: whoever it was entered against, or once they are off the list, the one of the name on it, as
       By supplier counts the bill */
    function vendor() {
      var l = arr(cacheNow().vendors), i;
      for (i = 0; id && i < l.length; i++) if (l[i] && !l[i]._deleted && String(l[i].id) === id) return l[i];
      return name ? root.NextCounter.vendorOf(l, name) : null;
    }
    function coming() { return ctx.arriving ? ctx.arriving(draw) : ''; }
    function title() { var v = loaded() ? vendor() : null; return v ? nameOf(v) : (name || tt('ctSupplier')); }
    function body() {
      if (failed || (loaded() && unread())) return KT.error({ title: tt('shCouldNot', [tt('spWhatOne')]), act: 'spRetry' });
      if (!loaded()) return KT.skeleton(4);
      var c = cacheNow(), v = vendor(), wait = coming(), now = ctx.now();
      if (!v && !name) return wait ? KT.skeleton(4) : KT.empty({ icon: 'people', title: tt('spGone') });
      var bills = billsOf(c.vendors, c.purchases, v, name);
      return (v ? detailsHtml(v, ctx) : (wait ? '' : '<p class="sh-fact">' + esc(tt('spNotOnList')) + '</p>')) +
        unpaidHtml(bills, now, wait) + updated(ctx, draw) + billsHtml(bills, limit, now, wait);
    }
    /* Not over a step: what is typed in it stays, and its way back draws this from the records as they are then. */
    function draw() {
      if (!hh || !hh.el || (step && step.on())) return;
      var t = hh.el.querySelector('.k-sheet-title');
      if (t) t.textContent = title();
      hh.renew(body());
      watch();
    }
    /* "Not sent yet" goes when it is sent, which nothing tells a sheet: while a bill here says it, the list of what waits
       is looked at again (it is in memory), and this is drawn once it is another one. Not under a press. */
    function waiting() {
      var p = pendingOf(), c = cacheNow();
      return p.length && loaded() ? billsOf(c.vendors, c.purchases, vendor(), name).filter(function (b) { return p.indexOf(String(b.id)) >= 0; }).length : 0;
    }
    function watch() {
      var n = waiting(), el = hh.el;
      clearTimeout(timer);
      if (n) timer = setTimeout(function () { if (el.isConnected && hh.el === el) { if (waiting() === n) watch(); else KT.afterPress(draw); } }, SOON);
    }
    function load() { Promise.resolve(ctx.load(STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); }); }

    /* A bill: the bill sheet's own body, with no way from its supplier to its supplier. */
    function openBill(from) {
      var id = String(from.args), html = bill();
      function bill() {
        var c = cacheNow(), b = arr(c.purchases).filter(function (x) { return x && !x._deleted && String(x.id) === id; })[0];
        return b ? root.NextCounter.billBody(b, c, ctx, { still: true }) : '';
      }
      if (!html) { draw(); return; }
      step = root.NextStep.open(hh, { body: html, fresh: bill, onBack: function () { step = null; draw(); }, from: from });
      step.bill = id;
    }
    /* Read again first: somebody may have paid it, or its photo may have gone up, since this was drawn. */
    function payBill() {
      var mine = step;
      if (busy || !mine || !mine.bill) return;
      busy = true;
      Promise.resolve(root.DB.get('purchases', mine.bill)).then(function (b) {
        if (!b || b._deleted || paid(b)) return { ok: true, was: true };
        return root.NextCounter.markPaid(b, ctx);
      }).then(function (r) {
        busy = false;
        if (!r || !r.ok) return;
        if (!r.was && offline()) KT.toast(tt('shSavedPhone'));
        if (mine.on()) mine.end(); else draw();
      }, function () { busy = false; KT.toast(tt('shNotSaved')); });
    }

    /* Correct the details. */
    function fixFoot() {
      var same = !Object.keys(readDetails(fix.form, fix.base).set).length, why = fix.saving || !same ? '' : tt('spNoChange');
      return KT.button({ label: tt(fix.saving ? 'shSaving' : 'spFixSave'), kind: 'primary', act: 'spFixSave', disabled: fix.saving || same, hint: why });
    }
    function paintFoot() { root.NextJob.setFooter(hh, fixFoot(), 1); }
    function box(k) { return hh.el.querySelector('#sp-' + k); }
    function readFix() { FIELDS.forEach(function (k) { var n = box(k); if (n) fix.form[k] = n.value; }); }
    function openFix(from) {
      var v = vendor();
      if (!v || !ctx.can('addPurchase')) return;
      fix = { id: String(v.id), base: detailsOf(v), form: detailsOf(v), saving: false };
      var mine = fix, err = function (k) { return '<p class="sh-err" id="sp-e-' + k + '" role="alert" hidden></p>'; };
      step = root.NextStep.open(hh, {
        /* The GSTIN's box takes more than its 15: one pasted with its spaces was cut short, and then refused for it. */
        body: KT.group({ rows: [KT.field({ id: 'sp-phone', label: tt('spPhone'), type: 'tel', maxlength: 20, value: fix.base.phone })] }) + err('phone') + '<div class="sh-gap"></div>' +
          KT.group({ rows: [KT.field({ id: 'sp-gstin', label: tt('spGstin'), autocap: 'characters', stack: true, maxlength: 24, value: fix.base.gstin })] }) + err('gstin') + '<div class="sh-gap"></div>' +
          KT.group({ rows: [KT.field({ id: 'sp-city', label: tt('spCity'), maxlength: 40, value: fix.base.city })] }) +
          '<p class="fl-lab-t">' + esc(tt('spNotes')) + '</p><div class="k-group"><textarea class="me-text" id="sp-notes" rows="3" maxlength="300" aria-label="' + esc(tt('spNotes')) + '">' + esc(fix.base.notes) + '</textarea></div>',
        footer: fixFoot(), n: 1, from: from,
        guard: function () { readFix(); return !!Object.keys(readDetails(mine.form, mine.base).set).length; },
        onBack: function () { step = null; fix = null; draw(); }
      });
    }
    function saveFix() {
      var mine = fix, at = step;
      if (!mine || mine.saving) return;
      readFix();
      var got = readDetails(mine.form, mine.base), first = null;
      ['phone', 'gstin'].forEach(function (k) {
        var p = hh.el.querySelector('#sp-e-' + k), n = box(k), w = got.bad[k];
        if (p) { p.textContent = w ? tt(w) : ''; p.hidden = !w; }
        if (n) { if (w) { n.setAttribute('aria-invalid', 'true'); n.setAttribute('aria-describedby', 'sp-e-' + k); first = first || n; } else n.removeAttribute('aria-invalid'); }
      });
      if (first) { first.focus(); return; }
      if (!Object.keys(got.set).length) return;
      mine.saving = true;
      paintFoot();
      function back(word) { mine.saving = false; KT.toast(tt(word)); if (fix === mine) paintFoot(); }
      Promise.resolve(root.DB.get('vendors', mine.id)).then(function (v) {
        if (!v || v._deleted) { back('spGone'); return; }
        FIELDS.forEach(function (k) { if (got.set[k] !== undefined) v[k] = got.set[k]; });
        v.updatedAt = ctx.now();
        return ctx.write('vendors', v).then(function () {
          if (typeof App !== 'undefined' && App.count) App.count('supplier:details');
          KT.toast(tt(offline() ? 'shSavedPhone' : 'spFixSaved'));
          if (at.on()) { hh.dirty(false); at.end(); } else draw();
        });
      }).catch(function () { back('shNotSaved'); });
    }

    return {
      name: 'supplier', title: title(), detent: 'large', body: body(), fresh: draw,
      onOpen: function (h) {
        hh = h;
        var el = h.el;
        step = null; fix = null;                         // the desk draws it on a new element: a step was on the old one
        el.addEventListener('input', function () {
          if (!fix || fix.saving) return;
          readFix();
          h.dirty(!!Object.keys(readDetails(fix.form, fix.base).set).length);
          paintFoot();
        });
        KT.on(el, 'spCall', function (b) { root.location.href = 'tel:' + String(b.args); });
        KT.on(el, 'spFix', openFix);
        KT.on(el, 'spFixSave', saveFix);
        KT.on(el, 'spBill', openBill);
        KT.on(el, 'ctMarkPaid', payBill);
        KT.on(el, 'spMore', function () { limit += CAP; draw(); });
        KT.on(el, 'spRetry', function () { failed = false; hh.update(KT.skeleton(4)); load(); });
        if (again) draw(); else watch();
        again = true;
        if (!loaded()) load();
      }
    };
  }

  /* ===== Registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('suppliers', suppliersSpec, { bills: { id: 'suppliers-list', where: 'sheet:suppliers' } });
    App.defineSheet('supplier', supplierSpec, { bills: { id: 'supplier-bills', where: 'sheet:supplier' }, addPurchase: { id: 'supplier-fix', where: 'sheet:supplier' } });
    if (App.slot) {
      App.slot('counterMore', { cap: 'bills', sheet: 'suppliers', args: {}, icon: 'people', order: 95, control: 'counter-suppliers', title: function () { return tt('spTitle'); } });
      App.slot('moneyOwed', { cap: 'bills', sheet: 'suppliers', args: {}, order: 10, control: 'money-suppliers', title: function () { return tt('spBy'); } });
    }
  }

  var api = { indexOf: indexOf, matcher: matcher, billsOf: billsOf, finder: finder, dialOf: dialOf, readDetails: readDetails, detailsOf: detailsOf, FIELDS: FIELDS, CAP: CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
