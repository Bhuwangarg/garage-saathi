/* Saathi Next -- reading a supplier's bill. Plain script, ES5; global NextBillRead. Words: prefix br. No sheet of its own:
 * next/screens/counter.js draws Stock arrived and Item, and asks here. Test: test_next_billread.js (node),
 * test_next_arrivals_browser.js (Chrome, the real server). Spec: docs/v2/plan/saathi-next-parity-ui.md 5.2, 5.3, 16.3.
 *
 * WHAT IT DOES. The photo of the bill goes to the server (Sync.aiBill; sync_server.py read_bill, bill_ai.py), and what
 * comes back is put into the draft of the sheet that asked. NOTHING HERE WRITES A RECORD: the storekeeper checks every
 * line and presses Save. Three rules hold it to that (spec 19):
 *   - it never replaces what he typed himself (fill, `typed`);
 *   - a line is matched to a part only when it is sure, the part number exactly, else the name exactly, as v2 did
 *     (v2/screens/store.js matchPart; the node test holds the two together). Anything less is listed for him to say: a
 *     wrong part received is stock under the wrong name;
 *   - a line for a part he has already added by hand is left out: added, the same stock would be on the book twice. An
 *     item still open while the reading lands is settled when he finishes it (settle).
 *
 * THE DRAFT is the counter's (stockSpec), and these fields of it are read and set here:
 *   supplier, newSupplier, gstin, billNo, date, total, totalBy    the form ('sum' | 'read' | 'own': whose the total is)
 *   typed       { supplier, billNo, date }: what he put in himself
 *   items       [{ key, partId | newKey, qty, rate, line, read }]    `line`: the bill's own line, where he said what it is;
 *               `read`: put there by a reading and not touched since, so the next reading may take it away
 *   lines       the lines of the bill matched to no part: [{ key, at, text, partNo, unit, qty, rate, amount }]
 *   newParts    the parts made on this bill: [{ key, name, unit, level, partNo }]
 *   openKey     the item or line that is open in its own sheet: a reading leaves that one alone
 *   today       the day the sheet was opened, as the app's clock has it: the date a bill has when none was read or typed
 *   read        what the last reading said, for the checks and for the bill's record; null before the first
 *   rd          { state: 'idle' | 'reading' | 'read' | 'failed' | 'limit', since }: where the reading stands */
var NextBillRead = (function (root) {
  'use strict';

  W.register({
    brRead: { en: 'Read the bill', hi: 'बिल पढ़िए' },
    brReadAgain: { en: 'Read it again', hi: 'फिर से पढ़िए' },
    brReading: { en: 'Reading the bill · {0} s', hi: 'बिल पढ़ा जा रहा है · {0} सेकंड' },
    brKeepTyping: { en: 'You can keep typing.', hi: 'आप लिखते रहिए।' },
    brNeedsSignal: { en: 'Reading the bill needs a connection. Enter it by hand.', hi: 'बिल पढ़ने के लिए इंटरनेट चाहिए। हाथ से भरिए।' },
    brReadBy: { en: 'Read by Claude. Check every line.', hi: 'Claude ने पढ़ा। हर लाइन जाँचिए।' },
    brFailed: { en: 'The bill could not be read. Enter it by hand.', hi: 'बिल पढ़ा नहीं जा सका। हाथ से भरिए।' },
    brLimit: { en: 'Today\'s bill readings are used up. Enter the bill by hand.', hi: 'आज के लिए बिल पढ़ने की सीमा पूरी हो गई। बिल हाथ से भरिए।' },
    brUnmatchedHead: { en: 'Not matched to a part', hi: 'किसी पुर्ज़े से नहीं मिला' },
    brUnmatchedFoot: { en: 'These lines stay on the bill and do not change stock.', hi: 'ये लाइनें बिल पर रहेंगी और स्टॉक नहीं बदलेंगी।' },
    brNewTag: { en: 'New part', hi: 'नया पुर्ज़ा' },
    brNewSupplier: { en: 'New supplier. It is added to the list when you save.', hi: 'नया सप्लायर। सेव करने पर सूची में जुड़ जाएगा।' },
    brGstin: { en: 'GSTIN', hi: 'GSTIN' },
    brChkLine: { en: 'Line {0}: {1} × {2} is {3}, but the bill says {4}.', hi: 'लाइन {0}: {1} × {2} = {3}, पर बिल में {4} लिखा है।' },
    brChkSub: { en: 'The lines add up to {0}. The bill\'s subtotal says {1}.', hi: 'लाइनों का जोड़ {0} है। बिल के उप-जोड़ में {1} लिखा है।' },
    brChkTotal: { en: 'Subtotal and GST make {0}. The bill\'s total says {1}.', hi: 'उप-जोड़ और GST मिलाकर {0} होता है। बिल के कुल में {1} लिखा है।' },
    brChkNoTotal: { en: 'No total could be read. Type the bill\'s total.', hi: 'कुल पढ़ा नहीं जा सका। बिल का कुल लिखिए।' }
  });

  function K() { return root.Kit; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function trim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function low(s) { return trim(s).toLowerCase(); }
  /* words as one line: what is a list or an object where a word should be is no word */
  function said(v) { return typeof v === 'string' || typeof v === 'number' ? trim(String(v).replace(/\s+/g, ' ')) : ''; }

  /* A figure as somebody typed it or as the server read it: 14868, "14,868.50", "₹ 600". null when it is none. */
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var s = v.replace(/[,\s\u20B9]/g, '');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
  }
  /* Digits a field can be edited in: "14868", or "14868.50" with paise. */
  function plain(n) { var r = Math.round(Number(n) * 100) / 100; return r % 1 ? r.toFixed(2) : String(r); }
  function dayOk(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')), d = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return !!d && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
  }

  /* ===== The catalogue, as the bill's lines are looked up in it ================================================= */

  /* Once per reading, not once per line: 40 lines against 2,400 parts were 96,000 comparisons. The first part of a
     number, and of a name, is the one that is found, as v2's walk through the list found it. */
  function index(parts) {
    var ix = { no: Object.create(null), name: Object.create(null) }, i, p, no, nm;
    for (i = 0; parts && i < parts.length; i++) {
      p = parts[i];
      if (!p || p._deleted) continue;
      no = low(p.partNo); nm = low(p.name);
      if (no && !ix.no[no]) ix.no[no] = p;
      if (nm && !ix.name[nm]) ix.name[nm] = p;
    }
    return ix;
  }
  function matchPart(ln, ix) {
    var no = low(ln && ln.partNo), nm = low(ln && ln.name);
    return (no && ix.no[no]) || (nm && ix.name[nm]) || null;
  }

  /* The unit a new part starts from: what the bill calls it, else a piece. */
  var UNITS = ['pc', 'set', 'L', 'kg', 'm', 'box'];
  var UNIT_OF = { PC: 'pc', PCS: 'pc', NOS: 'pc', NO: 'pc', SET: 'set', L: 'L', LTR: 'L', LITRE: 'L', KG: 'kg', M: 'm', MTR: 'm', BOX: 'box' };
  function unitOf(s) { var u = trim(s).toUpperCase().replace(/\.$/, ''); return Object.prototype.hasOwnProperty.call(UNIT_OF, u) ? UNIT_OF[u] : 'pc'; }

  /* ===== The answer ============================================================================================= */

  /* How long an answer is waited for. The server gives Claude 50 s (sync_server.py _anthropic) and the photo has to get
     there on the yard's line; the browser alone would wait for minutes on a line that hangs. */
  var WAIT_MS = 120000;

  /* read(photo) -> { ok: true, bill, checks, model } | { limit: true } | { failed: true }. It never throws. */
  function read(photo) {
    var S1 = root.Sync, timer = null;
    var late = new Promise(function (res) { timer = setTimeout(function () { res(null); }, WAIT_MS); });
    var asked = Promise.resolve().then(function () { return S1.aiBill(photo); }).then(null, function () { return null; });
    return Promise.race([asked, late]).then(function (out) { clearTimeout(timer); return answer(out); });
  }
  /* What came back, cleaned; an answer that is no bill, or a bill with nothing read on it, could not be read. */
  function answer(out) {
    if (out && out.status === 429) return { limit: true };
    var b = out && out.ok && out.bill, lines = [], i, ln;
    if (!b || typeof b !== 'object') return { failed: true };
    for (i = 0; Array.isArray(b.lines) && i < b.lines.length; i++) {
      ln = b.lines[i];
      if (!ln || typeof ln !== 'object' || !said(ln.name)) continue;
      lines.push({ at: i, name: said(ln.name), partNo: said(ln.partNo), unit: said(ln.unit), qty: num(ln.qty), rate: num(ln.rate), amount: num(ln.amount) });
    }
    var bill = { supplier: said(b.supplier), gstin: said(b.gstin).toUpperCase(), billNo: said(b.billNo), date: dayOk(b.date) ? b.date : '',
      lines: lines, subtotal: num(b.subtotal), total: num(b.total), as: b };
    if (!lines.length && !bill.supplier && !bill.billNo && bill.total === null) return { failed: true };
    return { ok: true, bill: bill, checks: Array.isArray(out.checks) ? out.checks : [], model: said(out.model) };
  }

  /* The supplier of that name, of two of one name the one with that number (NextCounter.vendorOf's rule); else the one
     with the number, whatever it is called here. */
  function supplierBy(vendors, name, gstin) {
    var want = low(name), first = null, by = null, i, v, his;
    for (i = 0; vendors && i < vendors.length; i++) {
      v = vendors[i];
      if (!v || v._deleted || !trim(v.name)) continue;
      his = !!gstin && said(v.gstin).toUpperCase() === gstin;
      if (want && low(v.name) === want) {
        if (his) return v;
        if (!first) first = v;
      }
      if (!by && his) by = v;
    }
    return first || by;
  }

  /* The answer put into the draft. `uid()` names a line or an item. Returns the groups it changed, for the fade.
     The form says what this photo says and what he typed, and no more. A wrong bill photographed first and the right one
     after it, with no number or GSTIN of its own to read, was saved with those of the first; so what this reading does not
     have is emptied, unless he typed it, and the date is today's again. A day that has not come yet was misread. */
  function fill(st, res, parts, vendors, uid) {
    var b = res.bill, ch = {}, ix = index(parts), mine = {}, kept = {}, items = [], lines = [];
    var put = function (k, v, group) { if (st[k] !== v) { st[k] = v; ch[group] = true; } };

    put('gstin', b.gstin, 'supplier');
    if (!(st.typed.supplier && (trim(st.supplier) || trim(st.newSupplier)))) {
      var v = supplierBy(vendors, b.supplier, b.gstin);
      put('supplier', v ? trim(v.name) : '', 'supplier');
      st.supplierId = v ? String(v.id) : '';
      put('newSupplier', v ? '' : b.supplier, 'supplier');
    }
    if (!(st.typed.billNo && trim(st.billNo))) put('billNo', b.billNo, 'bill');
    if (!(st.typed.date && st.date)) put('date', b.date && b.date <= st.today ? b.date : st.today, 'bill');
    /* no total read: the field stands empty for him to type in. The sum of the lines would look like the bill's own. */
    if (!(st.totalBy === 'own' && trim(st.total))) { st.total = b.total === null ? '' : plain(b.total); st.totalBy = 'read'; ch.total = true; }

    st.items.forEach(function (it) {
      if (it.read && it.key !== st.openKey) { ch.items = true; return; }      // an earlier reading's, and nobody touched it
      items.push(it);
      if (it.partId) mine[it.partId] = true;
      if (it.line) kept[low(it.line.text)] = true;
    });
    st.newParts.forEach(function (n) {                                         // a part made on this bill, while an item is of it
      if (items.some(function (it) { return it.newKey === n.key; })) kept[low(n.name)] = true;
    });
    st.lines.forEach(function (l) { if (l.key === st.openKey) { lines.push(l); kept[low(l.text)] = true; } });
    b.lines.forEach(function (ln) {
      var p = matchPart(ln, ix);
      if (p) {
        if (Object.prototype.hasOwnProperty.call(mine, p.id)) return;         // he has it on the bill already
        items.push({ key: uid(), partId: p.id, name: said(p.name), qty: Math.round(ln.qty || 0), rate: ln.rate || 0, line: null, read: true });
        ch.items = true;
      } else if (!Object.prototype.hasOwnProperty.call(kept, low(ln.name))) {
        lines.push({ key: uid(), at: ln.at, text: ln.name, partNo: ln.partNo, unit: ln.unit, qty: ln.qty, rate: ln.rate, amount: ln.amount });
      }
    });
    if (lines.length || st.lines.length) ch.lines = true;
    st.items = items;
    st.lines = lines;
    st.read = { bill: b, checks: res.checks, model: res.model };
    return ch;
  }

  /* An item finished in its own sheet after a reading had landed under it, which fill() could not leave out: it was no
     item yet, or an item of another part. What the reading put on the bill for the same part goes, as it would have stayed
     off had he finished first; so does the unmatched line that is the part he made. Bought once, it was on the shelf
     twice. */
  function settle(st, item, made) {
    st.items = st.items.filter(function (it) { return !it.read || it.key === item.key || !item.partId || it.partId !== item.partId; });
    if (made) st.lines = st.lines.filter(function (l) { return low(l.text) !== low(made.name); });
  }

  /* What the server found does not add up (bill_ai.py checks), one sentence each. The lines count from 1, as they do on
     the paper. One with a figure missing says nothing. */
  function checkLines(rd) {
    var out = [], money = function (v) { return root.fmt.rupees(num(v)); };
    (rd ? rd.checks : []).forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      if (c.what === 'no total read') { out.push(tt('brChkNoTotal')); return; }
      if (num(c.expected) === null || num(c.written) === null) return;
      if (c.what === 'qty x rate') {
        var ln = Array.isArray(rd.bill.as.lines) ? rd.bill.as.lines[c.line] : null;
        if (!ln || num(ln.qty) === null || num(ln.rate) === null) return;
        out.push(tt('brChkLine', [Number(c.line) + 1, String(num(ln.qty)), money(ln.rate), money(c.expected), money(c.written)]));
      } else if (c.what === 'lines vs subtotal') out.push(tt('brChkSub', [money(c.expected), money(c.written)]));
      else if (c.what === 'subtotal + GST vs total') out.push(tt('brChkTotal', [money(c.expected), money(c.written)]));
    });
    return out;
  }

  /* What the bill's record keeps of the reading (v2's shape, store.js readByAi). */
  function record(rd) { return { lines: Array.isArray(rd.bill.as.lines) ? rd.bill.as.lines : [], subtotal: rd.bill.subtotal, total: rd.bill.total, model: rd.model }; }

  /* ===== The block under the photo ============================================================================== */

  function offline() {
    var n = root.navigator, s = root.Sync;
    if (n && n.onLine === false) return true;
    try { return !!(s && s.info && s.info().status === 'offline'); } catch (e) { return false; }
  }
  /* Which of the block's states stands. `coming`: the first copy of the parts is still on its way (app.js ctx.arriving),
     and a line whose part has only not come yet would be called unmatched. */
  function stateOf(st, coming) {
    if (!st.photo || !root.Sync || typeof root.Sync.aiBill !== 'function') return '';
    if (st.rd.state === 'reading' || st.rd.state === 'read' || st.rd.state === 'limit') return st.rd.state;
    if (offline()) return 'offline';
    if (coming) return 'coming';
    return st.rd.state === 'failed' ? 'failed' : 'ready';
  }
  function secs(st, now) { return tt('brReading', [Math.max(0, Math.floor((now - st.rd.since) / 1000))]); }
  function blockHtml(st, now, coming) {
    var s = stateOf(st, coming), foot = function (x) { return '<p class="k-foot">' + esc(x) + '</p>'; };
    var button = function (id) { return '<div class="ct-more">' + K().button({ label: tt(id), kind: 'secondary', icon: 'receipt', act: 'brRead', control: 'stockin-read' }) + '</div>'; };
    if (s === 'ready') return button('brRead');
    if (s === 'offline') return foot(tt('brNeedsSignal'));
    if (s === 'coming') return foot(coming);
    if (s === 'reading') {
      return '<div class="ct-more">' + K().group({ rows: [K().row({ icon: { name: 'clock', tone: 'blue' },
        title: { html: '<span class="pa-num" data-br-secs>' + esc(secs(st, now)) + '</span>' }, sub: tt('brKeepTyping') })] }) + '</div>';
    }
    if (s === 'read') return foot(tt('brReadBy'));
    if (s === 'failed') return '<p class="sh-err">' + esc(tt('brFailed')) + '</p>' + button('brReadAgain');
    if (s === 'limit') return '<p class="sh-err">' + esc(tt('brLimit')) + '</p>';
    return '';
  }

  var api = { num: num, plain: plain, said: said, index: index, matchPart: matchPart, UNITS: UNITS, unitOf: unitOf, read: read, answer: answer, fill: fill, settle: settle,
    checkLines: checkLines, record: record, offline: offline, stateOf: stateOf, secs: secs, blockHtml: blockHtml, WAIT_MS: WAIT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
